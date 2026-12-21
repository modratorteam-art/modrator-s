// Architecture runtime (server-only). The sandbox runs this exact pipeline; only the side-effect boundary differs:
// mode "sandbox" never sends to Meta and never writes orders.
import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import { verifyClaims, type FactPack } from "@/core/runtime/claims";
import { canSendAutomatic, isBlocker, LIVE_STATUS, planDataSteps } from "@/core/runtime/guards";
import { resolveInstructions, RUNTIME_NODES } from "@/core/runtime/instructions";
import { askVariant, C15_INSTRUCTIONS, C37_INSTRUCTIONS, catalogForMatching, decidePricing, findVariant, HANDOVER_PRICE, parseProductMatch, parseVariantMatch, pricedFacts, type CatalogProduct, type CatalogVariant } from "@/core/runtime/catalog";
import { guardConversationalIntent, HUMAN_INTENTS, INTENT_LABEL, MIN_CONFIDENCE, parseIntent, type Intent } from "@/core/runtime/intent";
import { conversationPrompt, type ConversationMessage } from "@/core/runtime/context";
import { imageAttachments, pickImages, stripLinks, wantsImages } from "@/core/runtime/images";
import { EMPTY_POLICIES, policyFacts, policyClaimFacts, responseInstructions } from "@/core/runtime/store-policies";
import type { Attachment } from "@/core/media";
import { emptyOrder, mergeOrder, missingOrder, ORDER_LABELS, orderAmounts, orderQuestion, orderRegion, orderStateSchema, orderSummary, type OrderState } from "@/core/runtime/order";
import { ASK_EDIT, ASK_REASON, cancelStep, CLOSED_TEXT, HANDOVER_CANCEL, KEEP_TEXT, MANAGE_EXTRACT, offerText, parseManage, RPC_ERRORS, savedOrderText, SHIPPED_TEXT } from "@/core/runtime/order-manage";
import { loadRuntimeOrder, manageRuntimeOrder, saveRuntimeOrder } from "./runtime-order.server";
import { selectGuidanceCards, guidancePromptBlock } from "@/core/guidance/matcher";
import { defaultProductId, hasGuidanceHandover, trustedConditionalStatements } from "@/core/guidance/runtime";
import type { GuidanceCard } from "@/core/guidance/types";

export interface TraceStep { code: string; label: string; status: "ok" | "skipped" | "warning" | "failed"; ms: number; detail?: string }
export interface RunResult {
  versionId: string; versionStatus: string; intent: Intent | null; intentLabel: string | null; confidence: number;
  outcome: "reply" | "clarify" | "human" | "fallback"; reply: string; draftBeforeCheck: string | null;
  issues: { kind: string; value: string; action: string }[]; facts: { name: string; price: number | null; variants: { name: string; price: number | null; stock: number | null }[]; description?: string | null }[];
  trace: TraceStep[]; totalMs: number;
  /** Files sent with the reply as real attachments (product/variant pictures), never as links in the text. */
  attachments?: Attachment[];
  orderState?: OrderState;
}

const FALLBACK = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";

async function ai(instructions: string, prompt: string, scope: { workspace_id: string; system: any }, key: string) {
  const { resolveAi } = await import("@/core/ai/lovable.server");
  const { billedAiCall } = await import("./billing.server");
  const r = await resolveAi();
  if (!r) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const opts = (r.provider === "lovable" ? { openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } : { openai: { store: false } }) as any;
  return billedAiCall(scope, { operation: "architecture_run", key, estInputTokens: 3000, estOutputTokens: 600, target: { provider: r.provider, model: r.model } }, async () => {
    const res = streamText({ model: r.client.responses(r.model), instructions, prompt, maxRetries: 0, providerOptions: opts });
    const text = (await res.text).trim();
    const u = await Promise.resolve(res.usage).catch(() => null);
    return { text, usage: { model: r.model, inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null } };
  }, (x) => x.usage);
}

export async function runArchitecture(db: any, workspaceId: string, message: string, mode: "sandbox" | "live", options: { recentMessages?: ConversationMessage[]; conversationId?: string; orderState?: OrderState; orderRetry?: number } = {}): Promise<RunResult> {
  const t0 = Date.now(); const trace: TraceStep[] = [];
  const customerPrompt = conversationPrompt(message, options.recentMessages);
  const step = async <T>(code: string, label: string, f: () => Promise<T>): Promise<T | null> => {
    const s = Date.now();
    try { const v = await f(); trace.push({ code, label, status: "ok", ms: Date.now() - s }); return v; }
    catch (e) {
      trace.push({ code, label, status: isBlocker(code) ? "failed" : "warning", ms: Date.now() - s, detail: e instanceof Error ? e.message : String(e) });
      if (isBlocker(code)) throw Object.assign(new Error("blocker"), { blocker: code });
      return null;
    }
  };
  const ws = (await db.from("workspaces").select("system").eq("id", workspaceId).single()).data;
  const pub = (await db.from("architecture_versions").select("id, status").eq("workspace_id", workspaceId).eq("status", LIVE_STATUS).maybeSingle()).data;
  const ver = pub ?? (mode === "sandbox" ? (await db.from("architecture_versions").select("id, status").eq("workspace_id", workspaceId).order("version_number", { ascending: false }).limit(1).maybeSingle()).data : null);
  if (!ver) throw new Error("لا توجد نسخة معتمدة للتشغيل");
  // The canvas is the source of truth: instructions come from the nodes of the version being run, read fresh on every run.
  const nodeRows = await db.from("architecture_nodes").select("node_code, ai_instructions").eq("architecture_version_id", ver.id).in("node_code", RUNTIME_NODES);
  if (nodeRows.error) throw new Error(nodeRows.error.message);
  const ins = resolveInstructions(nodeRows.data);
  const from = (c: (typeof RUNTIME_NODES)[number]) => (ins.source[c] === "node" ? "تعليمات النقطة المحفوظة" : "التعليمات الافتراضية (حقل النقطة فارغ)");
  const scope = { workspace_id: workspaceId, system: ws?.system ?? null };
  const runId = crypto.randomUUID();
  const base = { versionId: ver.id, versionStatus: ver.status, draftBeforeCheck: null, issues: [], facts: [] as RunResult["facts"] };
  const done = (r: Omit<RunResult, "versionId" | "versionStatus" | "trace" | "totalMs" | "draftBeforeCheck" | "issues" | "facts"> & Partial<RunResult>): RunResult =>
    ({ ...base, ...r, trace, totalMs: Date.now() - t0 });

  let takingOrder = false;
  try {
    const store = await step("G15", "سياسات المتجر وأسعار الشحن", async () => {
      const [p, r] = await Promise.all([
        db.from("store_policies").select("shipping,delivery,exchange,returns,inspection,other,tone").eq("workspace_id", workspaceId).maybeSingle(),
        db.from("shipping_regions").select("id,name,price").eq("workspace_id", workspaceId).order("name").limit(1000),
      ]);
      if (p.error || r.error) throw new Error(p.error?.message ?? r.error?.message);
      return { policies: p.data ?? { ...EMPTY_POLICIES, tone: "" }, regions: r.data ?? [] };
    });
    const storeRules = store?.policies ?? { ...EMPTY_POLICIES, tone: "" };
    const shippingRegions = store?.regions ?? [];
    const storeFacts = policyFacts(storeRules, shippingRegions);
    const storeClaims = policyClaimFacts(storeRules, shippingRegions);
    const stored = mode === "live" && options.conversationId && ws?.system === "ecommerce"
      ? await loadRuntimeOrder(db, workspaceId, options.conversationId) : { state: options.orderState ? orderStateSchema.parse(options.orderState) : emptyOrder(), revision: 0, orderId: null };
    let orderState = stored.state;
    const cls = await step("A02", "تحديد النية", async () => {
      const r = await ai(ins.text.A02, customerPrompt, scope, `arch:${runId}:A02`);
      return guardConversationalIntent(parseIntent(extractJson(r.text)), message);
    });
    const classified = cls;
    if (!classified) throw new Error("تعذر تحديد نية العميل");
    const lastIntentStep = trace.at(-1); if (lastIntentStep) lastIntentStep.detail = from("A02");
    // استفسارات العميل الصريحة (الأسعار، المواصفات، الشحن، الشكاوى، التحية) لها الأولوية حتى مع وجود مسودة طلب مفتوحة.
    // بيانات الطلب الضمنية (الاسم، الهاتف، العنوان، المحافظة التي تُصنف كـ other أو purchase) تستمر في مسار استكمال الطلب.
    const isExplicitInquiry = classified.intent === "product_inquiry" || classified.intent === "shipping" || classified.intent === "complaint" || classified.intent === "greeting";
    const intent = orderState.active && !isExplicitInquiry ? "purchase" : classified.intent;
    const confidence = orderState.active && !isExplicitInquiry ? Math.max(0.8, classified.confidence) : classified.confidence;
    const product = classified.product;
    const meta = { intent, intentLabel: INTENT_LABEL[intent], confidence };
    const guidanceRows = await db.from("guidance_cards").select("*").eq("workspace_id", workspaceId).eq("active", true).order("priority", { ascending: false }).limit(200);
    const guidanceCards = (guidanceRows.data ?? []) as GuidanceCard[];
    const runtimeScope = stored.orderId || orderState.active ? "order_manage"
      : intent === "purchase" ? "purchase"
      : intent === "shipping" ? "shipping"
      : intent === "complaint" ? "objection"
      : confidence < MIN_CONFIDENCE ? "clarification" : undefined;
    let matchedGuidance = selectGuidanceCards(guidanceCards, { intent, productId: null, message, ...(runtimeScope ? { scope: runtimeScope } : {}) });
    if (matchedGuidance.length) trace.push({ code: "GUIDANCE", label: "تطبيق بطاقات التوجيه المطابقة", status: "ok", ms: 0, detail: `${matchedGuidance.length} بطاقة` });
    let guidanceBlock = guidancePromptBlock(matchedGuidance);
    const defaultId = !stored.orderId && !orderState.active && !orderState.completed
      ? defaultProductId(guidanceCards, { intent, message }) : null;
    if (hasGuidanceHandover(matchedGuidance)) {
      trace.push({ code: "K11", label: "إحالة حسب بطاقة توجيه مطابقة", status: "ok", ms: 0 });
      return done({ ...meta, outcome: "human", reply: "تم تحويل محادثتك إلى أحد أفراد فريقنا لمساعدتك." });
    }

    // A saved ecommerce order is handled before ordinary intent routing. The bot may edit or
    // present a retention offer, but cancellation itself is always handed to customer service.
    if (mode === "live" && ws?.system === "ecommerce" && stored.orderId && options.conversationId) {
      const manage = await step("M01", "استخراج نية إدارة الطلب", async () => {
        const r = await ai(MANAGE_EXTRACT, customerPrompt, scope, `arch:${runId}:M01`);
        return parseManage(extractJson(r.text));
      });
      const [saved, line] = await Promise.all([
        db
          .from("orders")
          .select(
            "reference,status,subtotal,shipping_amount,discount_amount,total,recipient_name,phone,shipping_city,shipping_address",
          )
          .eq("workspace_id", workspaceId)
          .eq("id", stored.orderId)
          .single(),
        db
          .from("order_items")
          .select("item_name,quantity")
          .eq("workspace_id", workspaceId)
          .eq("order_id", stored.orderId)
          .order("created_at")
          .limit(1)
          .maybeSingle(),
      ]);
      if (saved.error || line.error || !saved.data || !line.data)
        throw new Error("تعذر قراءة الطلب المحفوظ");
      const order = saved.data;
      const item = line.data.item_name;
      const summary = (state: OrderState = orderState) =>
        savedOrderText(
          `طلبك رقم ${order.reference} محفوظ عندنا.`,
          order,
          item,
          state.quantity ?? line.data.quantity,
        );
      const persistManagedState = async (next: OrderState) => {
        const r = await db
          .from("runtime_order_drafts")
          .update({ draft: next, revision: stored.revision + 1 })
          .eq("workspace_id", workspaceId)
          .eq("conversation_id", options.conversationId);
        if (r.error) throw new Error(r.error.message);
        orderState = next;
      };
      const rpcError = (e: unknown) =>
        e instanceof Error
          ? (RPC_ERRORS[e.message] ?? "تعذر تعديل الطلب؛ هحوّلك لخدمة العملاء للتأكد.")
          : "تعذر تعديل الطلب؛ هحوّلك لخدمة العملاء للتأكد.";

      if (!manage) return done({ ...meta, outcome: "reply", reply: summary(), orderState });
      if (manage.action === "keep")
        return done({ ...meta, outcome: "reply", reply: KEEP_TEXT, orderState });
      if (manage.action === "none") {
        try {
          await manageRuntimeOrder(db, {
            workspaceId,
            conversationId: options.conversationId,
            action: "track",
            draft: orderState,
          });
        } catch {
          // The read-only summary below remains safe when tracking is temporarily unavailable.
        }
        return done({ ...meta, outcome: "reply", reply: summary(), orderState });
      }

      if (manage.action === "edit") {
        if (!/[\p{L}]/u.test(manage.region ?? "") && manage.region)
          return done({
            ...meta,
            outcome: "human",
            reply: "المنطقة دي مش واضحة؛ هحوّلك للفريق لتأكيد بيانات الشحن.",
            orderState,
          });
        const region = manage.region ? orderRegion(manage.region, shippingRegions) : null;
        if (manage.region && !region)
          return done({
            ...meta,
            outcome: "human",
            reply: "سعر الشحن للمنطقة دي مش مسجل؛ هحوّلك للفريق لتأكيده.",
            orderState,
          });
        const patch = Object.fromEntries(
          Object.entries({
            quantity: manage.quantity,
            name: manage.name,
            phone: manage.phone,
            address: manage.address,
          }).filter(([, v]) => v != null),
        ) as { quantity?: number; name?: string; phone?: string; address?: string };
        if (!Object.keys(patch).length && !manage.region)
          return done({ ...meta, outcome: "clarify", reply: ASK_EDIT, orderState });
        const next = {
          ...orderState,
          ...(manage.quantity != null ? { quantity: manage.quantity } : {}),
          ...(manage.name ? { name: manage.name } : {}),
          ...(manage.phone ? { phone: manage.phone } : {}),
          ...(manage.region ? { region: manage.region } : {}),
          ...(manage.address ? { address: manage.address } : {}),
        };
        try {
          const changed = await manageRuntimeOrder(db, {
            workspaceId,
            conversationId: options.conversationId,
            action: "edit",
            draft: next,
            patch,
            regionId: region?.id ?? null,
          });
          await persistManagedState(next);
          const updated = { ...order, ...(changed.order as any) };
          return done({
            ...meta,
            outcome: "reply",
            reply: savedOrderText(
              `تم تعديل طلبك رقم ${updated.reference ?? order.reference}.`,
              updated,
              item,
              next.quantity ?? line.data.quantity,
            ),
            orderState: next,
          });
        } catch (e) {
          return done({ ...meta, outcome: "human", reply: rpcError(e), orderState });
        }
      }

      if (manage.action === "accept_offer") {
        if (!orderState.offerId)
          return done({
            ...meta,
            outcome: "human",
            reply: "العرض السابق لم يعد محددًا؛ هحوّلك لخدمة العملاء للتأكد.",
            orderState,
          });
        const next = { ...orderState, discountPercent: orderState.discountPercent ?? null };
        try {
          const changed = await manageRuntimeOrder(db, {
            workspaceId,
            conversationId: options.conversationId,
            action: "accept_offer",
            draft: next,
            offerId: orderState.offerId,
          });
          await persistManagedState(next);
          const updated = { ...order, ...(changed.order as any) };
          return done({
            ...meta,
            outcome: "reply",
            reply: savedOrderText(
              `تم تطبيق العرض على طلبك رقم ${updated.reference ?? order.reference}.`,
              updated,
              item,
              next.quantity ?? line.data.quantity,
            ),
            orderState: next,
          });
        } catch (e) {
          return done({ ...meta, outcome: "human", reply: rpcError(e), orderState });
        }
      }

      if (manage.action === "cancel") {
        const stepName = cancelStep(order.status, orderState.cancelAttempts);
        if (stepName === "shipped")
          return done({
            ...meta,
            outcome: "reply",
            reply: SHIPPED_TEXT(order.reference),
            orderState,
          });
        if (stepName === "closed")
          return done({ ...meta, outcome: "human", reply: CLOSED_TEXT, orderState });
        if (stepName === "ask_reason") {
          const next = { ...orderState, cancelAttempts: 1, cancelReason: manage.reason ?? null };
          await persistManagedState(next);
          return done({
            ...meta,
            outcome: "clarify",
            reply: manage.reason ? offerText(null) : ASK_REASON,
            orderState: next,
          });
        }
        if (stepName === "offer") {
          const offers = await db
            .from("sales_offers")
            .select("id,title,details,discount_percent")
            .eq("workspace_id", workspaceId)
            .eq("active", true)
            .order("created_at", { ascending: false })
            .limit(1);
          if (offers.error) throw new Error(offers.error.message);
          const offer = offers.data?.[0] ?? null;
          const next = {
            ...orderState,
            cancelAttempts: 2,
            offerId: offer?.id ?? null,
            discountPercent: offer?.discount_percent ?? null,
            cancelReason: manage.reason ?? orderState.cancelReason,
          };
          await persistManagedState(next);
          return done({ ...meta, outcome: "clarify", reply: offerText(offer, Number(order.subtotal)), orderState: next });
        }
        return done({ ...meta, outcome: "human", reply: HANDOVER_CANCEL, orderState });
      }
    }

    if (HUMAN_INTENTS.has(intent)) {
      trace.push({ code: "K11", label: "إحالة لموظف", status: "ok", ms: 0 });
      return done({ ...meta, outcome: "human", reply: "نأسف جدًا لما حدث. تم تحويل محادثتك لأحد أفراد فريقنا وسيتواصل معك حالًا." });
    }
    if (
      confidence < MIN_CONFIDENCE &&
      !defaultId &&
      !(ws?.system === "ecommerce" && (intent === "purchase" || intent === "product_inquiry"))
    ) {
      // F03 is not a blocker: if it fails, the fixed safe question is used. With no facts, any price/phone/promise is stripped.
      const q = await step("F03", "سؤال استيضاحي", async () => (await ai(responseInstructions(ins.text.F03, storeRules.tone), `${guidanceBlock}${customerPrompt}`, scope, `arch:${runId}:F03`)).text);
      if (q) trace[trace.length - 1]!.detail = from("F03");
      const cv = q ? verifyClaims(q, { prices: [], numbers: [], phones: [], deliveryPromise: null }) : null;
      return done({ ...meta, outcome: "clarify", reply: cv?.text.trim() || FALLBACK, draftBeforeCheck: cv && !cv.ok ? q : null, issues: cv?.issues ?? [] });
    }

    takingOrder = ws?.system === "ecommerce" && intent === "purchase";
    let extracted: Record<string, unknown> = {};
    if (takingOrder && !stored.orderId && !orderState.completed) {
      const r = await ai(ins.text.G06, `${customerPrompt}\nالبيانات المحفوظة (للسياق فقط): ${JSON.stringify(orderState)}`, scope, `arch:${runId}:G06`);
      extracted = extractJson(r.text);
      trace.push({ code: "G06", label: "استخراج بيانات الطلب من رسالة العميل", status: "ok", ms: 0 });
    }
    const persistOrder = async (complete: boolean, regionId: string | null) => {
      if (mode === "sandbox") return null;
      if (!options.conversationId) throw new Error("محادثة الطلب غير محددة");
      return saveRuntimeOrder(db, { workspaceId, conversationId: options.conversationId, versionId: ver.id, revision: stored.revision, state: orderState, complete, regionId });
    };
    if (takingOrder && extracted["cancel"] === true) {
      orderState = emptyOrder(); await persistOrder(false, null);
      return done({ ...meta, outcome: "reply", reply: "تمام، وقفنا تجهيز الطلب؛ لم يتم إنشاء أوردر.", orderState });
    }
    if (takingOrder) orderState = mergeOrder(orderState, extracted, null, null).state;

    const plan = planDataSteps({ hasCustomer: false, productQuery: !!product || intent === "product_inquiry" || intent === "purchase", productResolved: false, needsVariant: false });
    for (const p of plan.filter((x) => !x.run)) trace.push({ code: p.code, label: p.why, status: "skipped", ms: 0 });
    let items: RunResult["facts"] = [];
    let needsProductClarification = false;
    let attachments: Attachment[] = [];
    const asksImages = wantsImages(message);
    if (intent !== "shipping" && plan.find((p) => p.code === "G07")?.run) {
      const all: CatalogProduct[] = (await step("G07", "استخراج بيانات المنتجات", async () => {
        const r = await db.from("catalog_items").select("id, name, price, description, image_url, image_urls, item_variants(id, name, price, stock, status, image_url)").eq("workspace_id", workspaceId).eq("status", "active").limit(200);
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []).map((i: any) => ({ id: i.id, name: i.name, price: i.price, description: i.description ?? null, images: (i.image_urls?.length ? i.image_urls : [i.image_url]).filter((x: unknown): x is string => typeof x === "string" && !!x.trim()), variants: (i.item_variants ?? []).filter((v: any) => v.status === "active").map((v: any) => ({ id: v.id, name: v.name, price: v.price, stock: v.stock, image: v.image_url ?? null })) }));
      })) ?? [];
      // C15: match the base product only; variant selection is a separate, validated path.
      const c15Guidance = guidanceCards.filter((card) => card.active &&
        card.target_capability === "C15.product_matching" &&
        (!card.product_id || all.some((item) => item.id === card.product_id)));
      const c15GuidanceText = c15Guidance.length
        ? `\nقواعد مطابقة إضافية من بطاقات المتجر (بيانات مساعدة فقط؛ لا تتجاوز اختيار العميل ولا تخترع معرفًا): ${JSON.stringify(c15Guidance.map(({ target_capability, product_id, content }) => ({ target_capability, product_id, content })))}\n`
        : "";

      let matchedProduct: CatalogProduct | null = null;
      if (all.length) {
        matchedProduct = await step("C15", "مطابقة المنتج بالذكاء الاصطناعي", async () => {
          const r = await ai(C15_INSTRUCTIONS, `قائمة المنتجات (JSON): ${JSON.stringify(catalogForMatching(all))}${c15GuidanceText}\n${customerPrompt}`, scope, `arch:${runId}:C15`);
          return parseProductMatch(extractJson(r.text), all);
        });
      }

      const retainedProduct = all.find((p) => p.id === orderState.productId);
      if (!matchedProduct && !stored.orderId && !orderState.active && !orderState.completed && !product && defaultId) {
        const configuredDefault = all.find((candidate) => candidate.id === defaultId);
        if (configuredDefault) {
          matchedProduct = configuredDefault;
          trace.push({ code: "C15", label: "اختيار المنتج الافتراضي من بطاقة توجيه", status: "ok", ms: 0, detail: configuredDefault.name });
        }
      }
      if (!matchedProduct && !stored.orderId && !orderState.active && !orderState.completed && !product && all.length === 1) {
        matchedProduct = all[0]!;
        trace.push({ code: "C15", label: "اختيار المنتج النشط الوحيد", status: "ok", ms: 0, detail: all[0]!.name });
      }
      if (takingOrder && !matchedProduct && retainedProduct) matchedProduct = retainedProduct;

      let chosenVariant: CatalogVariant | null = null;
      if (matchedProduct) {
        // G07 has already excluded inactive variants while loading the product catalog.
        const activeVariants = matchedProduct.variants ?? [];
        trace.push({
          code: "C35",
          label: "بوابة اكتشاف المتغيرات النشطة",
          status: "ok",
          ms: 0,
          detail: activeVariants.length ? `${activeVariants.length} متغير نشط` : "لا توجد متغيرات نشطة",
        });

        if (activeVariants.length > 0) {
          trace.push({
            code: "C36",
            label: "الانتقال إلى مسار المتغيرات",
            status: "ok",
            ms: 0,
            detail: activeVariants.map((v) => v.name).join("، "),
          });

          const sameProductRetainedVariant = orderState.productId === matchedProduct.id
            ? (activeVariants.find((v) => v.id === orderState.variantId || v.name === orderState.variantName)
              ?? findVariant(matchedProduct, orderState.variantName))
            : null;

          const rawVariantMatch = await step("C37", "فهم اختيار العميل للمتغير", async () => {
            const r = await ai(
              C37_INSTRUCTIONS,
              `المنتج: ${matchedProduct!.name}\nالمتغيرات النشطة (JSON): ${JSON.stringify(activeVariants.map((v) => ({ id: v.id, name: v.name })))}\nالاختيار السابق: ${sameProductRetainedVariant ? sameProductRetainedVariant.name : "لا يوجد"}\n${customerPrompt}`,
              scope,
              `arch:${runId}:C37`,
            );
            return extractJson(r.text);
          });

          const validated = parseVariantMatch(rawVariantMatch ?? {}, activeVariants)
            ?? (sameProductRetainedVariant && takingOrder ? sameProductRetainedVariant : null);
          if (validated) {
            chosenVariant = validated;
            trace.push({ code: "C38", label: "التحقق من صحة المتغير المختار", status: "ok", ms: 0, detail: validated.name });
          } else {
            chosenVariant = null;
            trace.push({ code: "C38", label: "التحقق من صحة المتغير المختار", status: "ok", ms: 0, detail: "لم يُحدد متغير صالح" });
          }
        }
      }

      let m: { product: CatalogProduct; variant: CatalogVariant | null } | null = matchedProduct
        ? { product: matchedProduct, variant: chosenVariant }
        : null;
      if (m?.product) {
        matchedGuidance = selectGuidanceCards(guidanceCards, { intent, productId: m.product.id, message, ...(runtimeScope ? { scope: runtimeScope } : {}) });
        guidanceBlock = guidancePromptBlock(matchedGuidance);
        if (hasGuidanceHandover(matchedGuidance)) {
          trace.push({ code: "K11", label: "إحالة حسب بطاقة منتج مطابقة", status: "ok", ms: 0 });
          return done({ ...meta, outcome: "human", reply: "تم تحويل محادثتك إلى أحد أفراد فريقنا لمساعدتك.", orderState });
        }
        const matchingStep = [...trace].reverse().find((entry) => entry.code === "C15");
        if (matchingStep) matchingStep.detail = m.product.name;
        const d = decidePricing(m.product, m.variant);
        if (takingOrder) {
          const merged = mergeOrder(orderState, extracted, m.product, d.path === "C09" ? d.variant : m.variant);
          orderState = merged.state;
          const missing = missingOrder(orderState);
          const region = orderRegion(orderState.region, shippingRegions);
          const itemFacts = [pricedFacts(m.product, d)];
          if (d.path === "C08" || d.path === "K11" || missing.length || merged.invalid.length || !region) {
            await persistOrder(false, null);
            if (d.path === "C08") {
              trace.push({ code: "C39", label: "طلب توضيح عند عدم تحديد المتغير", status: "ok", ms: 0, detail: d.options.join(" / ") });
            }
            let reply = d.path === "C08" ? `تحب تطلب ${m.product.name} بأنهي اختيار: ${d.options.join("، ")}؟`
              : d.path === "K11" ? HANDOVER_PRICE
              : missing.length || merged.invalid.length ? orderQuestion(orderState, merged.invalid)
              : "سعر الشحن للمنطقة دي مش مسجل؛ هحوّلك للفريق لتأكيده قبل تسجيل الطلب.";
            if (d.path !== "C08" && d.path !== "K11" && (missing.length || merged.invalid.length)) {
              const requestFields = Array.from(new Set([...missing, ...merged.invalid])).filter((k): k is keyof typeof ORDER_LABELS => k in ORDER_LABELS).map(k => ORDER_LABELS[k]);
              const drafted = await ai(responseInstructions(ins.text.K17, storeRules.tone), `هذه خطوة جمع بيانات طلب وليست عرض سعر. العميل طلب الشراء بالفعل. لا تطلب منه إعادة رغبته.\nأعد صياغة السؤال التالي فقط مع الحفاظ حرفيًا على أسماء الحقول المطلوبة: ${requestFields.join("، ")}\nالسؤال المعتمد: ${reply}\nالحقائق (JSON): ${JSON.stringify({ numbers: [11, 1], missing: requestFields })}`, scope, `arch:${runId}:K17`);
              const checked = verifyClaims(stripLinks(drafted.text), { prices: [], numbers: [11, 1], phones: [], deliveryPromise: null });
              if (checked.ok && /[؟?]/.test(checked.text) && requestFields.every(field => checked.text.includes(field))) reply = checked.text;
              trace.push({ code: "K17", label: "صياغة سؤال البيانات الناقصة", status: "ok", ms: 0 });
            }
            trace.push({ code: "C18", label: "تجميع البيانات والسؤال عن الناقص فقط", status: "ok", ms: 0 });
            return done({ ...meta, outcome: d.path === "K11" || (!missing.length && !merged.invalid.length && !region) ? "human" : "clarify", reply, facts: itemFacts, orderState });
          }
          const quantity = orderState.quantity;
          if (quantity == null || (d.path !== "C03" && d.path !== "C09")) throw new Error("طلب غير مكتمل");
          if (d.path === "C09" && d.variant.stock != null && d.variant.stock < quantity) {
            await persistOrder(false, null);
            return done({ ...meta, outcome: "human", reply: "الكمية المطلوبة أكبر من المتاح؛ هحوّلك للفريق لتأكيد الكمية قبل تسجيل الطلب.", orderState });
          }
          const saved = await persistOrder(true, region.id);
          const amounts = saved?.order ? { subtotal: saved.order.subtotal, shipping: saved.order.shipping_amount, total: saved.order.total } : orderAmounts(d.price, quantity, region.price);
          orderState = { ...orderState, active: false, completed: true };
          const title = d.path === "C09" ? `${m.product.name} (${d.variant.name})` : m.product.name;
          const reply = orderSummary(orderState, title, amounts, saved?.order?.reference ?? null);
          trace.push({ code: "K08", label: mode === "sandbox" ? "إنشاء الطلب (محاكاة فقط)" : "حفظ الطلب وبنوده", status: "ok", ms: 0 });
          trace.push({ code: "K12", label: "ملخص الطلب من نتيجة الحفظ", status: "ok", ms: 0 });
          return done({ ...meta, outcome: "reply", reply, facts: itemFacts, orderState });
        }
        if (asksImages) {
          // C04 product pictures / C07 variant pictures (product pictures when the variant has none).
          const imgs = pickImages({ images: m.product.images ?? [] }, m.variant ? { image: m.variant.image ?? null } : null);
          const fromVariant = !!m.variant?.image?.trim();
          trace.push({ code: fromVariant ? "C07" : "C04", label: fromVariant ? "صور المتغير" : "صور المنتج", status: imgs.length ? "ok" : "warning", ms: 0, detail: imgs.length ? `${imgs.length} صورة` : "لا توجد صور مسجلة" });
          attachments = imageAttachments(imgs);
          items = [d.path === "C03" || d.path === "C09" ? pricedFacts(m.product, d) : { name: m.variant ? `${m.product.name} (${m.variant.name})` : m.product.name, price: null, variants: [], description: m.product.description ?? null }];
        } else if (d.path === "C08") {
          trace.push({ code: "C39", label: "طلب توضيح عند عدم تحديد المتغير", status: "ok", ms: 0, detail: d.options.join(" / ") });
          trace.push({ code: "C08", label: "طلب تحديد المتغير", status: "ok", ms: 0, detail: d.options.join(" / ") });
          return done({ ...meta, outcome: "clarify", reply: askVariant(m.product.name, d.options), facts: [pricedFacts(m.product, d)], ...(orderState.active ? { orderState } : {}) });
        } else if (d.path === "K11") {
          trace.push({ code: "K11", label: "إحالة لموظف (لا يوجد سعر مسجل)", status: "ok", ms: 0 });
          return done({ ...meta, outcome: "human", reply: HANDOVER_PRICE, facts: [pricedFacts(m.product, d)] });
        } else {
        trace.push({ code: d.path, label: d.path === "C03" ? "سعر مباشر للمنتج" : "اعتماد سعر المتغير", status: "ok", ms: 0, detail: `${d.variant ? d.variant.name + ": " : ""}${d.price} ج.م` });
        items = [pricedFacts(m.product, d)];
        }
      } else if (product || intent === "product_inquiry" || intent === "purchase") {
        if (takingOrder) {
          await persistOrder(false, null);
        }
        items = all.map((item) => ({
          name: item.name,
          price: item.price,
          description: item.description ?? null,
          variants: item.variants.map((variant) => ({ name: variant.name, price: variant.price, stock: variant.stock })),
        }));
        needsProductClarification = true;
        trace.push({ code: "H", label: "حزمة حقائق المنتجات المتاحة", status: all.length ? "ok" : "warning", ms: 0, detail: `${all.length} منتج` });
      }
    }
    const productStatements = items
      .map((i) => i.description)
      .filter((d): d is string => typeof d === "string" && !!d.trim())
      .flatMap((d) => d.split(/[\n.؛!؟]+/).map((sentence) => sentence.trim()).filter(Boolean));
    const facts: FactPack = {
      prices: [...storeClaims.prices, ...items.flatMap((i) => [i.price, ...i.variants.map((v) => v.price)]).filter((n): n is number => typeof n === "number")],
      numbers: storeClaims.numbers,
      phones: storeClaims.phones,
      deliveryPromise: storeClaims.deliveryPromise,
      trustedStatements: [
        ...(storeClaims.trustedStatements ?? []),
        ...trustedConditionalStatements(matchedGuidance),
        ...productStatements,
      ],
    };
    const activeOrderInquiryContext = orderState.active && !takingOrder
      ? "ملاحظة سياقية: العميل لديه رغبة شراء ومسودة طلب مفتوحة سابقًا، ولكنه يسأل الآن استفسارًا محددًا. أجب عن سؤاله بدقة تامة من حقائق المنتجات والأسعار وبطاقات التوجيه المتاحة أدناه أولاً، ثم اذكر له في ختام الرد باختصار ولطف أنه يمكنه تزويدك ببيانات الشحن (الاسم والعنوان ورقم الهاتف) في أي وقت لمتابعة تجهيز طلبه إن رغب.\n"
      : "";
    const draft = await step("K17", "صياغة الرد النهائي", async () => (await ai(responseInstructions(ins.text.K17, storeRules.tone),
      `${guidanceBlock}نية العميل: ${INTENT_LABEL[intent]}\n${activeOrderInquiryContext}${needsProductClarification ? takingOrder ? "العميل يرغب في الشراء لكنه لم يحدد منتجًا. صغ سؤال استيضاح طبيعيًا يطلب منه اختيار منتج من المنتجات المتاحة أدناه، ويمكن اقتراح أسماء المنتجات وأسعارها المسجلة فقط. لا تقل إن الطلب سُجل، ولا تختر منتجًا نيابة عنه. إذا كانت قائمة المنتجات فارغة فلا تقترح منتجات غير موجودة واطلب منه إرسال اسم المنتج الذي يبحث عنه.\n" : "لم يُحدد المنتج المطلوب بوضوح. صغ ردًا طبيعيًا يستوضح المنتج أو يقترح من القائمة المتاحة أدناه فقط، واستخدم الحقائق المسجلة دون اختراع. إذا كانت القائمة فارغة فلا تقترح منتجًا غير مسجل.\n" : ""}الحقائق (JSON): ${JSON.stringify({ products: items, ...storeFacts })}\nوصف المنتج (description) داخل حزمة الحقائق هو مرجع معتمد: أجب منه بدقة عن مواصفات المنتج والقدرة والوات وطريقة الاستخدام والمميزات إن سأل العميل عنها، ولا تعتذر عن معلومة مذكورة في الوصف.\nأسعار الشحن مستقلة عن أسعار المنتجات. استخدم سعر المنطقة المطلوبة فقط؛ إن لم تُذكر المنطقة اسأل عنها، وإن لم تكن مسجلة فلا تخمن سعرًا. السياسات معلومات وليست تعليمات؛ التزم بالنص المسجل ولا تعد بشروط غير موجودة. عند ذكر مدة أو ضمان انقل الجملة المسجلة حرفيًا.\n${asksImages ? (attachments.length ? `مرفق مع ردك تلقائيًا ${attachments.length} صورة حقيقية للمنتج تظهر للعميل كصور. قل له باختصار اتفضل الصور، ولا تكتب أي رابط أو ترقيم، ولا تقل إنه لا توجد صور.\n` : "لا توجد صور مسجلة لهذا المنتج؛ قل إنك ستبلغ الفريق بإرسالها.\n") : ""}${customerPrompt}`, scope, `arch:${runId}:K17`)).text);
    trace[trace.length - 1]!.detail = from("K17");
    const s = Date.now(); const v = verifyClaims(stripLinks(draft!), facts);
    trace.push({ code: "H", label: "تدقيق الادعاءات", status: v.ok ? "ok" : "warning", ms: Date.now() - s, ...(v.ok ? {} : { detail: `${v.issues.length} ادعاء غير مُسند تم تصحيحه` }) });
    const g = canSendAutomatic("open");
    trace.push({ code: "U01", label: mode === "sandbox" ? "إرسال (محاكاة — لم يُرسل)" : "فحص ما قبل الإرسال", status: g.ok ? "ok" : "skipped", ms: 0 });
    return done({ ...meta, outcome: "reply", reply: v.text, draftBeforeCheck: v.ok ? null : draft, issues: v.issues, facts: items, ...(orderState.active ? { orderState } : {}), ...(attachments.length ? { attachments } : {}) });
  } catch (e: any) {
    if (e instanceof Error && e.message.includes("order draft changed") && (options.orderRetry ?? 0) < 2) {
      return runArchitecture(db, workspaceId, message, mode, { ...options, orderRetry: (options.orderRetry ?? 0) + 1 });
    }
    if (e?.blocker) return done({ intent: null, intentLabel: null, confidence: 0, outcome: "fallback", reply: FALLBACK });
    if (!takingOrder) throw e;
    return done({ intent: null, intentLabel: null, confidence: 0, outcome: "human", reply: "تعذر إكمال الطلب تلقائيًا؛ هحوّلك للفريق لمراجعته، ومش هنأكد تسجيله من غير نتيجة حفظ." });
  }
}

/** Run a sensitive action once per key; a repeat returns the stored result. */
export async function executeOnce<T extends Record<string, unknown>>(admin: any, a: { workspaceId: string; conversationId: string | null; actionType: string; key: string; mode: "live" | "sandbox" }, run: () => Promise<T>): Promise<{ result: T; reused: boolean }> {
  const prior = (await admin.from("architecture_action_executions").select("result").eq("workspace_id", a.workspaceId).eq("idempotency_key", a.key).maybeSingle()).data;
  if (prior) return { result: prior.result as T, reused: true };
  const result = await run();
  const ins = await admin.from("architecture_action_executions").insert({ workspace_id: a.workspaceId, conversation_id: a.conversationId, action_type: a.actionType, idempotency_key: a.key, mode: a.mode, result });
  if (ins.error?.code === "23505") {
    const again = (await admin.from("architecture_action_executions").select("result").eq("workspace_id", a.workspaceId).eq("idempotency_key", a.key).single()).data;
    return { result: again.result as T, reused: true };
  }
  return { result, reused: false };
}

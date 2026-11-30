// Architecture runtime (server-only). The sandbox runs this exact pipeline; only the side-effect boundary differs:
// mode "sandbox" never sends to Meta and never writes orders. Not wired to live webhooks until the pilot gate opens.
import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import { verifyClaims, type FactPack } from "@/core/runtime/claims";
import { canSendAutomatic, isBlocker, LIVE_STATUS, planDataSteps } from "@/core/runtime/guards";
import { resolveInstructions, RUNTIME_NODES } from "@/core/runtime/instructions";
import { askVariant, C15_INSTRUCTIONS, catalogForMatching, decidePricing, HANDOVER_PRICE, parseMatch, pricedFacts, type CatalogProduct } from "@/core/runtime/catalog";
import { guardConversationalIntent, HUMAN_INTENTS, INTENT_LABEL, MIN_CONFIDENCE, parseIntent, type Intent } from "@/core/runtime/intent";
import { conversationPrompt, type ConversationMessage } from "@/core/runtime/context";

export interface TraceStep { code: string; label: string; status: "ok" | "skipped" | "warning" | "failed"; ms: number; detail?: string }
export interface RunResult {
  versionId: string; versionStatus: string; intent: Intent | null; intentLabel: string | null; confidence: number;
  outcome: "reply" | "clarify" | "human" | "fallback"; reply: string; draftBeforeCheck: string | null;
  issues: { kind: string; value: string; action: string }[]; facts: { name: string; price: number | null; variants: { name: string; price: number | null; stock: number | null }[] }[];
  trace: TraceStep[]; totalMs: number;
}

const FALLBACK = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
const CLARIFY = "ممكن توضح لي أكثر تقصد أي منتج أو أي خدمة؟ عشان أفيدك بدقة.";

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

export async function runArchitecture(db: any, workspaceId: string, message: string, mode: "sandbox" | "live", options: { recentMessages?: ConversationMessage[] } = {}): Promise<RunResult> {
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

  try {
    const cls = await step("A02", "تحديد النية", async () => {
      const r = await ai(ins.text.A02, customerPrompt, scope, `arch:${runId}:A02`);
      return guardConversationalIntent(parseIntent(extractJson(r.text)), message);
    });
    trace[trace.length - 1]!.detail = from("A02");
    const { intent, confidence, product } = cls!;
    const meta = { intent, intentLabel: INTENT_LABEL[intent], confidence };
    if (HUMAN_INTENTS.has(intent)) {
      trace.push({ code: "K11", label: "إحالة لموظف", status: "ok", ms: 0 });
      return done({ ...meta, outcome: "human", reply: "نأسف جدًا لما حدث. تم تحويل محادثتك لأحد أفراد فريقنا وسيتواصل معك حالًا." });
    }
    if (confidence < MIN_CONFIDENCE) {
      // F03 is not a blocker: if it fails, the fixed safe question is used. With no facts, any price/phone/promise is stripped.
      const q = await step("F03", "سؤال استيضاحي", async () => (await ai(ins.text.F03, customerPrompt, scope, `arch:${runId}:F03`)).text);
      if (q) trace[trace.length - 1]!.detail = from("F03");
      const cv = q ? verifyClaims(q, { prices: [], numbers: [], phones: [], deliveryPromise: null }) : null;
      return done({ ...meta, outcome: "clarify", reply: cv?.text.trim() || CLARIFY, draftBeforeCheck: cv && !cv.ok ? q : null, issues: cv?.issues ?? [] });
    }

    const plan = planDataSteps({ hasCustomer: false, productQuery: !!product || intent === "product_inquiry" || intent === "purchase", productResolved: false, needsVariant: false });
    for (const p of plan.filter((x) => !x.run)) trace.push({ code: p.code, label: p.why, status: "skipped", ms: 0 });
    let items: RunResult["facts"] = [];
    if (plan.find((p) => p.code === "G07")?.run) {
      const all: CatalogProduct[] = (await step("G07", "استخراج بيانات المنتجات", async () => {
        const r = await db.from("catalog_items").select("id, name, price, item_variants(name, price, stock, status)").eq("workspace_id", workspaceId).eq("status", "active").limit(200);
        if (r.error) throw new Error(r.error.message);
        return (r.data ?? []).map((i: any) => ({ id: i.id, name: i.name, price: i.price, variants: (i.item_variants ?? []).filter((v: any) => v.status !== "archived").map((v: any) => ({ name: v.name, price: v.price, stock: v.stock })) }));
      })) ?? [];
      // C15: the AI maps colloquial wording onto a real catalog id (names only, no prices); code validates the id.
      const m = all.length ? await step("C15", "مطابقة المنتج بالذكاء الاصطناعي", async () => {
        const r = await ai(C15_INSTRUCTIONS, `المنتجات (JSON): ${JSON.stringify(catalogForMatching(all))}\n${customerPrompt}`, scope, `arch:${runId}:C15`);
        return parseMatch(extractJson(r.text), all);
      }) : null;
      if (m?.product) {
        trace[trace.length - 1]!.detail = m.product.name + (m.variant ? ` — ${m.variant.name}` : "");
        const d = decidePricing(m.product, m.variant);
        if (d.path === "C08") {
          trace.push({ code: "C08", label: "طلب تحديد المتغير", status: "ok", ms: 0, detail: d.options.join(" / ") });
          return done({ ...meta, outcome: "clarify", reply: askVariant(m.product.name, d.options), facts: [pricedFacts(m.product, d)] });
        }
        if (d.path === "K11") {
          trace.push({ code: "K11", label: "إحالة لموظف (لا يوجد سعر مسجل)", status: "ok", ms: 0 });
          return done({ ...meta, outcome: "human", reply: HANDOVER_PRICE, facts: [pricedFacts(m.product, d)] });
        }
        trace.push({ code: d.path, label: d.path === "C03" ? "سعر مباشر للمنتج" : "اعتماد سعر المتغير", status: "ok", ms: 0, detail: `${d.variant ? d.variant.name + ": " : ""}${d.price} ج.م` });
        items = [pricedFacts(m.product, d)];
      } else if (product || intent === "product_inquiry" || intent === "purchase") {
        trace.push({ code: "H", label: "حزمة الحقائق", status: "warning", ms: 0, detail: "المنتج غير موجود في الكتالوج" });
        return done({ ...meta, outcome: "reply", reply: product ? `للأسف مش لاقي "${product}" عندنا حاليًا. تحب أرشح لك منتجات متاحة؟` : CLARIFY });
      }
    }
    const facts: FactPack = {
      prices: items.flatMap((i) => [i.price, ...i.variants.map((v) => v.price)]).filter((n): n is number => typeof n === "number"),
      numbers: [], phones: [], deliveryPromise: null,
    };
    const draft = await step("K17", "صياغة الرد النهائي", async () => (await ai(ins.text.K17,
      `نية العميل: ${INTENT_LABEL[intent]}\nالحقائق (JSON): ${JSON.stringify(items)}\n${customerPrompt}`, scope, `arch:${runId}:K17`)).text);
    trace[trace.length - 1]!.detail = from("K17");
    const s = Date.now(); const v = verifyClaims(draft!, facts);
    trace.push({ code: "H", label: "تدقيق الادعاءات", status: v.ok ? "ok" : "warning", ms: Date.now() - s, ...(v.ok ? {} : { detail: `${v.issues.length} ادعاء غير مُسند تم تصحيحه` }) });
    const g = canSendAutomatic("open");
    trace.push({ code: "U01", label: mode === "sandbox" ? "إرسال (محاكاة — لم يُرسل)" : "فحص ما قبل الإرسال", status: g.ok ? "ok" : "skipped", ms: 0 });
    return done({ ...meta, outcome: "reply", reply: v.text, draftBeforeCheck: v.ok ? null : draft, issues: v.issues, facts: items });
  } catch (e: any) {
    if (e?.blocker) return done({ intent: null, intentLabel: null, confidence: 0, outcome: "fallback", reply: FALLBACK });
    throw e;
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

import { streamText } from "ai";
import { z } from "zod";
import { extractJson } from "@/core/ai/json";
import { normalizeEgyptianArabic } from "@/core/defined-cards/intent-context";
import { routeCustomerIntent, type IntentRoutingResult } from "@/core/defined-cards/intent-router";
import {
  classifyCustomerIntent,
  DeterministicMockClassifierModel,
} from "@/core/defined-cards/intent-classifier";
import { planExecution } from "@/core/defined-cards/execution-planner";
import { analyzeAndExtractStageThree } from "@/core/defined-cards/extraction-analysis";
import { consolidateEntities } from "@/core/defined-cards/entity-consolidator";
import { extractUniversalEntities } from "@/core/defined-cards/entity-extractor";
import { evaluateActionDecision } from "@/core/defined-cards/decision-engine";
import { assembleCards } from "@/core/defined-cards/card-assembler";
import {
  DEFINED_CARD_IDS,
  INTENT_IDS,
  type ActionDecision,
  type CardId,
  type CatalogProductSnapshot,
  type IIntentClassifierModel,
  type ReceptionOutput,
  type ResolvedIntentOutput,
  type StoreCardContent,
  type UniversalExtractedEntities,
} from "@/core/defined-cards/types";
import type { Attachment } from "@/core/media";
import { verifyClaims, type FactPack } from "@/core/runtime/claims";
import { FACTS_GUARD } from "@/core/runtime/instructions";
import {
  EMPTY_POLICIES,
  policyClaimFacts,
  type Policies,
  type ShippingRegion,
} from "@/core/runtime/store-policies";
import {
  decidePricing,
  findVariant,
  type CatalogProduct,
  type CatalogVariant,
} from "@/core/runtime/catalog";
import {
  emptyOrder,
  normalizeOrderPhone,
  orderAmounts,
  orderRegion,
  orderStateSchema,
} from "@/core/runtime/order";
import { imageAttachments, pickImages, stripLinks, wantsImages } from "@/core/runtime/images";
import type { OrderResult } from "@/core/defined-cards/stages";
import type { IOrderExecutionService } from "@/core/defined-cards/interfaces";
import type { BillScope } from "./billing.server";
import { getOrSeedStoreCards } from "./defined-cards.server";
import { loadRuntimeOrder, saveRuntimeOrder } from "./runtime-order.server";

export interface PipelineParams {
  workspaceId: string;
  conversationId: string;
  messageText: string;
  recentMessages?: Array<{ direction: "inbound" | "outbound"; body: string }>;
  mode: "sandbox" | "live";
  customerId?: string;
  /** Stable operation identity from the inbound webhook; used for billing idempotency. */
  messageId?: string;
  /** The active architecture version is required by the order-save RPC. */
  versionId?: string;
}

export interface PipelineResult {
  outcome: "reply" | "clarify" | "human" | "fallback";
  reply: string;
  intent: string;
  confidence: number;
  primaryCard: string;
  helperCards: string[];
  decision: string;
  factPack: FactPack;
  attachments: Attachment[];
  issues: Array<{ kind: string; value: string; action: string }>;
  totalMs: number;
  orderCommitted: boolean;
}

export interface DraftRequest {
  instructions: string;
  prompt: string;
}

export interface PipelineDependencies {
  classifier?: IIntentClassifierModel;
  drafter?: { draft(request: DraftRequest): Promise<{ text: string }> };
  orders?: IOrderExecutionService;
}

type CatalogRow = {
  id: string;
  name: string;
  price: number | string | null;
  description?: string | null;
  image_url?: string | null;
  image_urls?: unknown;
  item_variants?: Array<{
    id?: string;
    name: string;
    price: number | string | null;
    stock: number | string | null;
    status?: string;
    image_url?: string | null;
  }>;
};

type ClassifierRaw = {
  primaryIntent: (typeof INTENT_IDS)[number] | "clarification_needed";
  confidence: number;
  customerGoal: string;
  sentiment: "positive" | "neutral" | "frustrated" | "urgent";
  intendedProductHint: string | null;
  matchedSignals: string[];
  clarificationReason?:
    "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
};

const EMPTY_FACTS: FactPack = {
  prices: [],
  numbers: [],
  phones: [],
  trustedStatements: [],
  deliveryPromise: null,
};
const FALLBACK = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
const CLARIFY_REPLY = "معلش، ممكن توضح لي تقصد إيه بالضبط عشان أساعدك صح؟";
const HUMAN_REPLY = "متأسفين على اللي حصل. حوّلت رسالتك لفريق خدمة العملاء لمراجعتها.";
const DRAFT_RULES =
  "اكتب ردًا واحدًا قصيرًا بالعامية المصرية. نفّذ القرار المحدد فقط. لا تضف سعرًا أو رقم هاتف أو وعدًا زمنيًا غير موجود حرفيًا في FactPack، ولا تكتب روابط. إذا كانت بيانات الطلب ناقصة فاسأل عن الناقص فقط. لا تنشئ طلبًا ولا تقل إنه تم تسجيله إلا إذا كان القرار commit_order_request ونجح الحفظ بالفعل.";
const classifierSchema = z.object({
  primaryIntent: z.enum([...INTENT_IDS, "clarification_needed"] as [string, ...string[]]),
  confidence: z.number().min(0).max(1),
  customerGoal: z.string().max(500),
  sentiment: z.enum(["positive", "neutral", "frustrated", "urgent"]),
  intendedProductHint: z.string().max(240).nullable(),
  matchedSignals: z.array(z.string().max(120)).max(20),
  clarificationReason: z
    .enum(["ambiguous_intent", "ambiguous_product", "conflicting_signals", "insufficient_context"])
    .nullable()
    .optional(),
});

const normalize = (value: string) =>
  normalizeEgyptianArabic(value)
    .replace(/[ـ\u064B-\u065F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const asNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value)))
    return Number(value);
  return null;
};
const safeArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];

function makeScope(system: string | null): BillScope {
  return { workspace_id: "", system: system as BillScope["system"] };
}

async function aiText(
  scope: BillScope,
  key: string,
  instructions: string,
  prompt: string,
  estimate: { input: number; output: number },
): Promise<string> {
  const [{ resolveAi }, { billedAiCall }] = await Promise.all([
    import("@/core/ai/lovable.server"),
    import("./billing.server"),
  ]);
  const ai = await resolveAi();
  if (!ai) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const providerOptions = (
    ai.provider === "lovable"
      ? { openai: { store: false, forceReasoning: true, reasoningEffort: "low" } }
      : { openai: { store: false } }
  ) as any;
  const result = await billedAiCall(
    scope,
    {
      operation: "architecture_run",
      key,
      estInputTokens: estimate.input,
      estOutputTokens: estimate.output,
      target: { provider: ai.provider, model: ai.model },
    },
    async () => {
      const response = streamText({
        model: ai.client.responses(ai.model),
        instructions,
        prompt,
        maxRetries: 0,
        providerOptions,
      });
      const text = (await response.text).trim();
      const usage = await Promise.resolve(response.usage).catch(() => null);
      return {
        text,
        usage: {
          model: ai.model,
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
        },
      };
    },
    (value) => value.usage,
  );
  return result.text;
}

function createAiClassifier(
  scope: BillScope,
  keyBase: string,
  productNames: string[],
): IIntentClassifierModel {
  return {
    async classify(context) {
      const fallback = () => new DeterministicMockClassifierModel().classify(context);
      const instructions = `أنت مصنف نوايا فقط. أعد JSON صالحًا فقط بالحقول primaryIntent, confidence, customerGoal, sentiment, intendedProductHint, matchedSignals, clarificationReason. النوايا المسموحة: ${[...INTENT_IDS, "clarification_needed"].join(", ")}. استخدم clarification_needed وثقة منخفضة عندما لا يتضح المقصود. لا تصنف الاستفسار عن السعر أو التوفر أو الشحن كطلب إنشاء أوردر. لا تصنف الشكوى كاستفسار عادي. intendedProductHint يجب أن يكون اسمًا حرفيًا من قائمة المنتجات التالية أو null. لا تستنتج منتجًا غير موجود. قائمة المنتجات: ${productNames.slice(0, 200).join(" | ")}`;
      const prompt = JSON.stringify(
        { currentMessage: context.text, recentMessages: context.recentMessages.slice(-10) },
        null,
        2,
      );
      let rawText: string;
      try {
        rawText = await aiText(scope, `${keyBase}:classify`, instructions, prompt, {
          input: 2000,
          output: 300,
        });
      } catch (error) {
        if (error instanceof Error && error.name === "InsufficientBalanceError") throw error;
        return fallback();
      }
      const parsedJson = extractJson(rawText);
      const parsed = classifierSchema.safeParse(parsedJson);
      if (!parsed.success) return fallback();
      const value = parsed.data;
      return {
        primaryIntent: value.primaryIntent as ClassifierRaw["primaryIntent"],
        confidence: value.confidence,
        customerGoal: value.customerGoal,
        sentiment: value.sentiment,
        intendedProductHint: value.intendedProductHint,
        matchedSignals: value.matchedSignals,
        ...(value.clarificationReason ? { clarificationReason: value.clarificationReason } : {}),
      };
    },
  };
}

function createAiDrafter(
  scope: BillScope,
  keyBase: string,
): NonNullable<PipelineDependencies["drafter"]> {
  let attempt = 0;
  return {
    async draft(request) {
      attempt += 1;
      const text = await aiText(
        scope,
        `${keyBase}:draft:${attempt}`,
        request.instructions,
        request.prompt,
        { input: 3000, output: 600 },
      );
      return { text };
    },
  };
}

function toCatalogProducts(rows: CatalogRow[]): CatalogProduct[] {
  return rows.map((row) => {
    const variantRows = (row.item_variants ?? []).filter(
      (variant) => !variant.status || variant.status === "active",
    );
    const variants: CatalogVariant[] = variantRows.map((variant) => ({
      ...(variant.id ? { id: variant.id } : {}),
      name: variant.name,
      price: asNumber(variant.price),
      stock: asNumber(variant.stock),
      image: variant.image_url ?? null,
    }));
    const images = safeArray(row.image_urls);
    if (images.length === 0 && row.image_url) images.push(row.image_url);
    return {
      id: row.id,
      name: row.name,
      price: asNumber(row.price),
      variants,
      images,
      description: row.description ?? null,
    };
  });
}

function toSnapshots(
  products: CatalogProduct[],
  matched: CatalogProduct | null,
  approvedUnitPrice: number | null,
): CatalogProductSnapshot[] {
  return products.map((product) => ({
    productId: product.id,
    productName: product.name,
    basePrice:
      matched?.id === product.id && approvedUnitPrice !== null ? approvedUnitPrice : product.price,
    variants: product.variants.map((variant) => ({
      id: variant.id ?? "",
      name: variant.name,
      price: variant.price,
    })),
  }));
}

function findCatalogProduct(hints: string[], products: CatalogProduct[]): CatalogProduct | null {
  const candidates = hints.map(normalize).filter((value) => value.length >= 3);
  const matches = products.filter((product) => {
    const name = normalize(product.name);
    return name.length >= 3 && candidates.some((candidate) => candidate.includes(name));
  });
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function normalizeAssistantMessages(
  messages: PipelineParams["recentMessages"],
): Array<{ role: string; text: string }> {
  return (messages ?? []).map((message) => ({
    role: message.direction === "outbound" ? "assistant" : "customer",
    text: message.body,
  }));
}

function hasOrderConfirmationCue(text: string): boolean {
  const normalized = normalize(text);
  const words = normalized.split(/[\s.,،!؟?؛:()\[\]{}"'«»]+/).filter(Boolean);
  const positive = [
    "تمام",
    "ايوه",
    "ايوا",
    "اه",
    "موافق",
    "اكد",
    "اكيد",
    "ماشي",
    "اوكي",
    "تم",
    "ok",
    "okay",
    "yes",
  ];
  const negative = ["لا", "مش", "بلاش", "الغي", "الغاء", "استني", "عدل", "غير", "تعديل"];
  return (
    words.some((word) => positive.includes(word)) && !words.some((word) => negative.includes(word))
  );
}

function isOrderConfirmationTurn(
  text: string,
  lastAssistant: string | null,
  values: string[],
): boolean {
  if (!lastAssistant || !hasOrderConfirmationCue(text)) return false;
  const assistant = normalize(lastAssistant);
  const asksConfirmation = ["اكد", "تأكيد", "تاكيد", "موافق", "الطلب مظبوط", "البيانات صحيحه"].some(
    (word) => assistant.includes(normalize(word)),
  );
  if (!asksConfirmation) return false;
  return values
    .filter((value) => value.trim().length >= 2)
    .every((value) => assistant.includes(normalize(value)));
}

function previousAssistant(
  recent: Array<{ direction: "inbound" | "outbound"; body: string }>,
): string | null {
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    const message = recent[index];
    if (message?.direction === "outbound") return message.body;
  }
  return null;
}

function previousOrderFlow(
  recent: Array<{ direction: "inbound" | "outbound"; body: string }>,
): boolean {
  const last = previousAssistant(recent);
  if (!last) return false;
  const assistant = normalize(last);
  const asksForOrderData = [
    "اسم المستلم",
    "رقم الموبايل",
    "العنوان بالتفصيل",
    "بيانات الشحن",
    "تأكيد الطلب",
    "ملخص الطلب",
  ].some((value) => assistant.includes(normalize(value)));
  if (!asksForOrderData) return false;
  return recent.some(
    (message) =>
      message.direction === "inbound" &&
      /(?:عايز|محتاج|عاوزه|عاوز).{0,24}(?:اطلب|اشتري|احجز)|احجزلي|سجل(?:لي|لى)? الطلب/.test(
        normalize(message.body),
      ),
  );
}

function asOrderReception(reception: ReceptionOutput): ResolvedIntentOutput {
  const evidence = reception.evidence;
  return {
    status: "resolved",
    primaryIntent: "order_creation",
    routeId: "route_order_creation",
    intendedProduct: reception.intendedProduct,
    customerGoal: "استكمال طلب بدأه العميل",
    confidence: Math.max(reception.confidence, 0.9),
    evidence: {
      ...evidence,
      matchedSignals: [...evidence.matchedSignals, "استمرارية طلب بدأه العميل"],
    },
  };
}

function replaceDecision(
  decision: ActionDecision,
  actionType: ActionDecision["actionType"],
  missingDataFields: string[],
  requiredNextStep: string,
): ActionDecision {
  return {
    ...decision,
    actionType,
    requiredNextStep,
    missingDataFields,
    isOrderDataComplete: false,
    isExplicitConfirmationReceived: false,
    decisionReason: `تم إيقاف التنفيذ حتى استكمال التحقق من: ${missingDataFields.join("، ") || requiredNextStep}`,
  };
}

function money(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function buildOrderSummary(params: {
  product: CatalogProduct;
  variant: CatalogVariant | null;
  entities: UniversalExtractedEntities;
  region: ShippingRegion;
  unitPrice: number;
}): string {
  const quantity =
    params.entities.order.quantity && params.entities.order.quantity > 0
      ? params.entities.order.quantity
      : 1;
  const amounts = orderAmounts(params.unitPrice, quantity, params.region.price);
  const productName = params.variant
    ? `${params.product.name} (${params.variant.name})`
    : params.product.name;
  return `ملخص طلبك: ${productName}، العدد ${quantity}. سعر القطعة ${money(params.unitPrice)} جنيه، الشحن ${money(amounts.shipping)} جنيه، والإجمالي ${money(amounts.total)} جنيه. المستلم ${params.entities.contact.recipientName}، رقم الموبايل ${params.entities.contact.normalizedPhone ?? params.entities.contact.phoneNumber}، العنوان ${params.region.name}، ${params.entities.shipping.streetAddress ?? params.entities.shipping.rawAddressText}. لو البيانات دي صحيحة، أكد الطلب بوضوح.`;
}

function sanitizeFacts(
  facts: FactPack,
  params: {
    databaseFacts: FactPack;
    products: CatalogProduct[];
    regions: ShippingRegion[];
    regionPrice?: number;
    quantity?: number;
    expectedTotal?: number;
    orderResult?: OrderResult | null;
  },
): FactPack {
  const knownPrices = new Set<number>([
    ...params.databaseFacts.prices,
    ...params.products.flatMap((product) =>
      [product.price, ...product.variants.map((variant) => variant.price)].filter(
        (value): value is number => typeof value === "number",
      ),
    ),
    ...params.regions.map((region) => region.price),
  ]);
  if (params.expectedTotal !== undefined) knownPrices.add(params.expectedTotal);
  if (params.orderResult) knownPrices.add(params.orderResult.total);
  const trustedNumbers = new Set<number>(params.databaseFacts.numbers);
  if (params.quantity !== undefined) trustedNumbers.add(params.quantity);
  if (params.orderResult) {
    for (const digits of params.orderResult.reference.match(/\d+/g) ?? [])
      trustedNumbers.add(Number(digits));
  }
  return {
    prices: facts.prices.filter(
      (value) => knownPrices.has(value) && (value !== 0 || params.regionPrice === 0),
    ),
    numbers: facts.numbers.filter((value) => trustedNumbers.has(value)),
    phones: facts.phones,
    trustedStatements: facts.trustedStatements ?? [],
    deliveryPromise: facts.deliveryPromise,
  };
}

function createOrdersService(params: {
  db: any;
  mode: PipelineParams["mode"];
  system: string;
  versionId?: string;
  product: CatalogProduct | null;
  variant: CatalogVariant | null;
  region: ShippingRegion | null;
  unitPrice: number | null;
  permitCommit: boolean;
  injected?: IOrderExecutionService;
}): IOrderExecutionService {
  if (params.injected) return params.injected;
  return {
    async saveDraft({ conversationId }) {
      return { draftId: conversationId };
    },
    async createOrder({ workspaceId, conversationId, payload }): Promise<OrderResult> {
      if (params.mode !== "live")
        return { orderId: "sandbox", reference: "تجريبي", total: Number(payload["total"] ?? 0) };
      if (!params.permitCommit) throw new Error("order_confirmation_required");
      if (!params.versionId) throw new Error("live_version_missing");
      if (!params.product || !params.region) throw new Error("product_or_region_unresolved");

      const phone = normalizeOrderPhone(String(payload["phone"] ?? ""));
      const name = String(payload["name"] ?? "").trim();
      const address = String(payload["address"] ?? "").trim();
      const quantity = Number(payload["quantity"] ?? 0);
      const submittedTotal = asNumber(payload["total"]);
      const unitPrice = params.unitPrice;
      const expectedTotal =
        params.region && unitPrice !== null && Number.isInteger(quantity) && quantity > 0
          ? orderAmounts(unitPrice, quantity, params.region.price).total
          : null;
      if (
        !phone ||
        name.length < 2 ||
        address.length < 6 ||
        !Number.isInteger(quantity) ||
        quantity < 1 ||
        unitPrice === null ||
        unitPrice <= 0 ||
        submittedTotal === null ||
        expectedTotal === null ||
        Math.abs(submittedTotal - expectedTotal) >= 0.005
      ) {
        throw new Error("order_data_incomplete");
      }

      const loaded = await loadRuntimeOrder(params.db, workspaceId, conversationId);
      if (loaded.orderId) {
        const existing = await params.db
          .from("orders")
          .select("id,reference,total")
          .eq("workspace_id", workspaceId)
          .eq("id", loaded.orderId)
          .maybeSingle();
        if (existing.error) throw new Error(existing.error.message);
        if (!existing.data) throw new Error("existing_order_unavailable");
        return {
          orderId: existing.data.id,
          reference: existing.data.reference ?? "",
          total: Number(existing.data.total ?? 0),
        };
      }

      const state = orderStateSchema.parse({
        ...loaded.state,
        active: true,
        completed: false,
        productId: params.product.id,
        variantId: params.variant?.id ?? null,
        variantName: params.variant?.name ?? null,
        name,
        phone,
        region: params.region.name,
        address,
        quantity,
        notes: null,
        unitPrice,
        shippingFee: params.region.price,
      });
      const saved = await saveRuntimeOrder(params.db, {
        workspaceId,
        conversationId,
        versionId: params.versionId,
        revision: loaded.revision,
        state,
        complete: true,
        regionId: params.region.id,
      });
      if (!saved.order) throw new Error("order_not_saved");
      return {
        orderId: saved.order.id,
        reference: saved.order.reference,
        total: saved.order.total,
      };
    },
    async trackOrder({ workspaceId, reference }) {
      const phone = normalizeOrderPhone(reference);
      let query = params.db
        .from("orders")
        .select("id,status,reference,total,created_at")
        .eq("workspace_id", workspaceId)
        .eq("system", params.system);
      query = phone ? query.eq("phone", phone) : query.eq("reference", reference);
      const result = await query.order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (result.error) throw new Error(result.error.message);
      if (!result.data) return null;
      const labels: Record<string, string> = {
        pending: "قيد المراجعة",
        review: "قيد المراجعة",
        confirmed: "تم تأكيد الطلب",
        deferred: "مؤجل",
        shipped: "اتشحن وهو مع شركة الشحن",
        delivered: "تم التسليم",
        cancelled: "ملغي",
        returned: "مرتجع",
        partially_delivered: "اتسلم جزء من الطلب",
        partially_returned: "اترجع جزء من الطلب",
      };
      return {
        status: labels[result.data.status] ?? "قيد المراجعة",
        reference: result.data.reference ?? "",
        total: Number(result.data.total ?? 0),
      };
    },
  };
}

function buildDraftRequest(params: {
  systemBlock: string;
  tone: string;
  decision: ActionDecision;
  factPack: FactPack;
  messageText: string;
  recent: Array<{ role: string; text: string }>;
  entities: UniversalExtractedEntities;
  matchedProduct: CatalogProduct | null;
}): DraftRequest {
  const tone = params.tone.trim() ? `\nنبرة المتجر (أسلوب فقط): ${params.tone.trim()}` : "";
  const productInfo = params.matchedProduct
    ? {
        id: params.matchedProduct.id,
        name: params.matchedProduct.name,
        description: params.matchedProduct.description ?? null,
      }
    : null;
  const prompt = [
    `القرار المطلوب: ${params.decision.actionType}`,
    `الهدف: ${params.decision.requiredNextStep}`,
    params.decision.missingDataFields.length
      ? `البيانات الناقصة: ${params.decision.missingDataFields.join("، ")}`
      : "",
    `FactPack المسموح: ${JSON.stringify(params.factPack)}`,
    `المنتج المطابق من الكتالوج: ${JSON.stringify(productInfo)}`,
    `بيانات الطلب التي ذكرها العميل (استخدمها فقط عند تلخيص الطلب): ${JSON.stringify(params.entities)}`,
    `آخر الرسائل: ${params.recent
      .slice(-10)
      .map((message) => `${message.role}: ${message.text}`)
      .join("\n")}`,
    `رسالة العميل الحالية: ${params.messageText}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    instructions: [params.systemBlock, tone, DRAFT_RULES, FACTS_GUARD].filter(Boolean).join("\n\n"),
    prompt,
  };
}

async function loadContext(
  db: any,
  workspaceId: string,
): Promise<{
  system: string | null;
  cards: StoreCardContent[];
  products: CatalogProduct[];
  regions: ShippingRegion[];
  policies: Policies;
  tone: string;
}> {
  const workspaceResult = await db
    .from("workspaces")
    .select("system")
    .eq("id", workspaceId)
    .maybeSingle();
  if (workspaceResult.error) throw new Error(workspaceResult.error.message);
  const system =
    typeof workspaceResult.data?.system === "string" ? workspaceResult.data.system : null;
  if (!system) throw new Error("workspace_system_unavailable");
  const [cards, productsResult, regionsResult, policiesResult] = await Promise.all([
    getOrSeedStoreCards(db, workspaceId),
    db
      .from("catalog_items")
      .select(
        "id,name,price,description,image_url,image_urls,item_variants(id,name,price,stock,status,image_url)",
      )
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .limit(200),
    db
      .from("shipping_regions")
      .select("id,name,price")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .order("name")
      .limit(1000),
    db
      .from("store_policies")
      .select("shipping,delivery,exchange,returns,inspection,other,tone")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .maybeSingle(),
  ]);
  for (const result of [productsResult, regionsResult, policiesResult]) {
    if (result.error) throw new Error(result.error.message);
  }
  const policyRow = policiesResult.data as (Policies & { tone?: string | null }) | null;
  const policies = policyRow
    ? {
        shipping: policyRow.shipping ?? "",
        delivery: policyRow.delivery ?? "",
        exchange: policyRow.exchange ?? "",
        returns: policyRow.returns ?? "",
        inspection: policyRow.inspection ?? "",
        other: policyRow.other ?? "",
      }
    : { ...EMPTY_POLICIES };
  const regions = (
    (regionsResult.data ?? []) as Array<{ id: string; name: string; price: number | string }>
  ).map((region) => ({
    id: region.id,
    name: region.name,
    price: asNumber(region.price) ?? 0,
  }));
  return {
    system,
    cards,
    products: toCatalogProducts((productsResult.data ?? []) as CatalogRow[]),
    regions,
    policies,
    tone: policyRow?.tone ?? "",
  };
}

export async function runDefinedCardsPipeline(
  adminDb: any,
  params: PipelineParams,
  dependencies: PipelineDependencies = {},
): Promise<PipelineResult> {
  const started = Date.now();
  const recent = params.recentMessages ?? [];
  const recentForModel = normalizeAssistantMessages(recent);
  let orderCommitted = false;
  let reply = FALLBACK;
  let outcome: PipelineResult["outcome"] = "fallback";
  let intent = "clarification_needed";
  let confidence = 0;
  let primaryCard = "card_general_topics";
  let helperCards: string[] = [];
  let decisionLabel = "clarify_details";
  let factPack: FactPack = { ...EMPTY_FACTS };
  let attachments: Attachment[] = [];
  let issues: PipelineResult["issues"] = [];

  const context = await loadContext(adminDb, params.workspaceId);
  const scope = {
    workspace_id: params.workspaceId,
    system: context.system as BillScope["system"],
  } satisfies BillScope;
  const messageKey = params.messageId ?? `${params.conversationId}:${crypto.randomUUID()}`;
  const classifier =
    dependencies.classifier ??
    createAiClassifier(
      scope,
      `dc:${messageKey}`,
      context.products.map((product) => product.name),
    );
  let classifierProductHint: string | null = null;
  const capturingClassifier: IIntentClassifierModel = {
    async classify(value) {
      const result = await classifier.classify(value);
      classifierProductHint = result.intendedProductHint;
      return result;
    },
  };
  const reception = await classifyCustomerIntent({
    text: params.messageText,
    recentMessages: recentForModel,
    model: capturingClassifier,
  });
  intent = reception.status === "resolved" ? reception.primaryIntent : "clarification_needed";
  confidence = reception.confidence;

  const lastAssistant = previousAssistant(recent);
  const priorOrderFlow = previousOrderFlow(recent);
  const orderConfirmationValues = [
    ...(reception.status === "resolved" ? [reception.intendedProduct.normalizedHint ?? ""] : []),
  ];
  const confirmedExistingSummary = isOrderConfirmationTurn(
    params.messageText,
    lastAssistant,
    orderConfirmationValues,
  );
  const continueOrder =
    priorOrderFlow &&
    intent !== "complaints" &&
    intent !== "order_tracking" &&
    intent !== "shipping_policy" &&
    intent !== "warranty_policy";
  const normalizedInbound = normalize(params.messageText);
  const beginOrderCollection =
    intent === "purchase_intent" &&
    /(?:عايز|محتاج|عاوزه|عاوز)\s+(?:اشتري|اشتريه|اشتريها)/.test(normalizedInbound) &&
    !/(?:بكام|السعر|سعر|شحن|توصيل|مصاريف)/.test(normalizedInbound);

  let effectiveReception: ReceptionOutput = reception;
  if (
    (continueOrder || confirmedExistingSummary) &&
    intent !== "complaints" &&
    intent !== "order_tracking"
  ) {
    effectiveReception = asOrderReception(reception);
    intent = "order_creation";
    confidence = effectiveReception.confidence;
  }

  let routing: IntentRoutingResult;
  if (effectiveReception.status === "clarification_needed") {
    routing = routeCustomerIntent({ reception: effectiveReception, rawText: params.messageText });
    decisionLabel = "clarify_details";
    return {
      outcome: "human",
      reply: CLARIFY_REPLY,
      intent,
      confidence,
      primaryCard: "",
      helperCards,
      decision: decisionLabel,
      factPack,
      attachments,
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }
  routing = routeCustomerIntent({ reception: effectiveReception, rawText: params.messageText });
  if (
    routing.status !== "routed" ||
    !routing.reception ||
    routing.reception.status !== "resolved"
  ) {
    return {
      outcome: "human",
      reply: CLARIFY_REPLY,
      intent,
      confidence,
      primaryCard,
      helperCards,
      decision: "clarify_details",
      factPack,
      attachments,
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }
  intent = routing.primaryIntent ?? intent;

  const customerTextHistory = recent
    .filter((message) => message.direction === "inbound")
    .map((message) => message.body);
  const allText = [
    params.messageText,
    ...customerTextHistory,
    ...(lastAssistant ? [lastAssistant] : []),
  ];
  const productCandidates = [
    classifierProductHint ?? "",
    reception.status === "resolved" ? (reception.intendedProduct.normalizedHint ?? "") : "",
    reception.status === "resolved" ? (reception.intendedProduct.rawMention ?? "") : "",
    ...allText,
  ];
  const matchedProduct = findCatalogProduct(productCandidates, context.products);
  const entitiesBefore = recent
    .filter((message) => message.direction === "inbound")
    .reduce<UniversalExtractedEntities | undefined>((previous, message) => {
      const extracted = extractUniversalEntities(message.body);
      return previous ? consolidateEntities(previous, extracted) : extracted;
    }, undefined);

  const activeCards = context.cards.filter((card) => card.isActive).map((card) => card.cardId);
  const primaryId = routing.boundPrimaryCard;
  if (!primaryId || !activeCards.includes(primaryId)) {
    return {
      outcome: "human",
      reply: HUMAN_REPLY,
      intent,
      confidence,
      primaryCard: primaryId ?? "card_general_topics",
      helperCards,
      decision: "escalate_to_human",
      factPack,
      attachments,
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }

  const plan = planExecution(routing.reception, {
    text: params.messageText,
    availableCards: activeCards,
  });
  primaryCard = plan.primaryCardId;
  const helperCardIds = plan.contextualHelperCards.map((card) => card.cardId);
  helperCards = helperCardIds;
  const storeContents = Object.fromEntries(
    context.cards.map((card) => [card.cardId, card]),
  ) as Partial<Record<CardId, StoreCardContent | null>>;
  const assembled = assembleCards({
    workspaceId: params.workspaceId,
    primaryCardId: plan.primaryCardId,
    helperCardIds,
    phaseCards: {
      receptionCardId: "card_customer_reception",
      responseVoiceCardId: "card_response_voice",
    },
    storeContents,
  });
  const analysis = analyzeAndExtractStageThree({
    plan,
    customerText: params.messageText,
    assembledCards: { primaryCard: assembled.primaryCard, helperCards: assembled.helperCards },
    ...(entitiesBefore ? { previousEntities: entitiesBefore } : {}),
  });
  const entities: UniversalExtractedEntities = {
    ...analysis.entities,
    contact: { ...analysis.entities.contact },
    shipping: { ...analysis.entities.shipping },
    order: { ...analysis.entities.order },
  };

  const normalizedCustomerText = normalize([params.messageText, ...customerTextHistory].join(" "));
  const mentionedRegion =
    context.regions.find((region) => normalizedCustomerText.includes(normalize(region.name))) ??
    null;
  const rawRegion =
    entities.shipping.governorate ?? entities.shipping.city ?? mentionedRegion?.name ?? null;
  const region = orderRegion(rawRegion, context.regions);
  if (region && !entities.shipping.governorate) entities.shipping.governorate = region.name;
  if (matchedProduct) entities.order.productNameHint = matchedProduct.name;
  else delete entities.order.productNameHint;

  let variant: CatalogVariant | null = matchedProduct
    ? findVariant(matchedProduct, entities.order.variantHint)
    : null;
  let approvedUnitPrice: number | null = null;
  let priceOptions: string[] = [];
  let pricingNeedsHuman = false;
  if (matchedProduct) {
    if (entities.order.variantHint && matchedProduct.variants.length > 0 && !variant) {
      priceOptions = matchedProduct.variants.map((item) => item.name);
    } else {
      const pricing = decidePricing(matchedProduct, variant);
      if (pricing.path === "C03" || pricing.path === "C09") {
        approvedUnitPrice = pricing.price;
        if (pricing.path === "C09") variant = pricing.variant;
      } else if (pricing.path === "C08") {
        priceOptions = pricing.options;
      } else {
        pricingNeedsHuman = true;
      }
    }
  }

  const assistantValues = [
    entities.contact.recipientName ?? "",
    entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "",
    entities.shipping.streetAddress ?? entities.shipping.rawAddressText ?? "",
    entities.shipping.governorate ?? "",
    matchedProduct?.name ?? "",
  ];
  const sameSummaryConfirmed = isOrderConfirmationTurn(
    params.messageText,
    lastAssistant,
    assistantValues,
  );
  const explicitConfirmationReceived = confirmedExistingSummary && sameSummaryConfirmed;
  const decision0 = evaluateActionDecision({
    plan,
    entities,
    stageThreeAnalysis: analysis,
    isExplicitConfirmationReceived: explicitConfirmationReceived,
  });
  let decision = decision0;

  const normalizedMessage = normalize(params.messageText);
  const explicitDirectBuy = beginOrderCollection && intent === "purchase_intent";
  if (explicitDirectBuy && decision.actionType === "answer_inquiry") {
    const missing = [
      !matchedProduct ? "productName" : "",
      !entities.contact.recipientName ? "recipientName" : "",
      !(entities.contact.normalizedPhone || entities.contact.phoneNumber) ? "phoneNumber" : "",
      !(entities.shipping.streetAddress ?? entities.shipping.rawAddressText)
        ? "shippingAddress"
        : "",
      !region ? "governorate" : "",
    ].filter(Boolean);
    decision = replaceDecision(
      decision,
      "collect_order_data",
      missing,
      "استكمال البيانات التي نحتاجها لتسجيل الطلب بعد تأكيد العميل",
    );
  }

  const orderActions =
    decision.actionType === "summarize_order_for_confirmation" ||
    decision.actionType === "commit_order_request";
  if (orderActions) {
    const missing = [
      !matchedProduct ? "productName" : "",
      !entities.contact.recipientName ? "recipientName" : "",
      !normalizeOrderPhone(entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "")
        ? "phoneNumber"
        : "",
      !(entities.shipping.streetAddress ?? entities.shipping.rawAddressText) ||
      (entities.shipping.streetAddress ?? entities.shipping.rawAddressText ?? "").trim().length < 6
        ? "shippingAddress"
        : "",
      !region ? "governorate" : "",
      !entities.order.quantity || entities.order.quantity < 1 ? "quantity" : "",
    ].filter(Boolean);
    if (missing.length > 0) {
      decision = replaceDecision(
        decision,
        "collect_order_data",
        missing,
        `طلب استكمال البيانات المفقودة: ${missing.join(" و ")}`,
      );
    } else if (priceOptions.length > 0) {
      decision = replaceDecision(
        decision,
        "collect_order_data",
        ["variant"],
        `اسأل العميل يختار واحد من: ${priceOptions.join("، ")}`,
      );
    } else if (pricingNeedsHuman || approvedUnitPrice === null) {
      decision = replaceDecision(
        decision,
        "escalate_to_human",
        [],
        "هيتواصل معاك مسؤول المبيعات حالًا يوضح لك السعر.",
      );
    } else if (decision.actionType === "commit_order_request" && !explicitConfirmationReceived) {
      decision = replaceDecision(
        decision,
        "summarize_order_for_confirmation",
        [],
        "عرض ملخص الطلب وانتظار تأكيد صريح من العميل",
      );
    }
  }
  const asksPrice = /(?:بكام|السعر|سعر|تكلفه)/.test(normalizedMessage);
  const asksShipping = /(?:شحن|توصيل|مصاريف|تكلفه)/.test(normalizedMessage);
  if (decision.actionType === "answer_inquiry" && asksPrice) {
    if (priceOptions.length > 0) {
      decision = replaceDecision(
        decision,
        "clarify_details",
        ["variant"],
        `اسأل العميل يختار واحدًا من الخيارات المسجلة: ${priceOptions.join("، ")}`,
      );
    } else if (!matchedProduct) {
      decision = replaceDecision(
        decision,
        "clarify_details",
        ["productName"],
        "اطلب اسم المنتج المقصود قبل ذكر أي سعر",
      );
    } else if (pricingNeedsHuman || approvedUnitPrice === null) {
      decision = replaceDecision(
        decision,
        "escalate_to_human",
        [],
        "هيتواصل معاك مسؤول المبيعات لتأكيد السعر المسجل.",
      );
    }
  }
  if (decision.actionType === "answer_inquiry" && asksShipping && !region) {
    decision = replaceDecision(
      decision,
      "clarify_details",
      ["governorate"],
      "اطلب اسم المحافظة أو المدينة للتحقق من تكلفة الشحن المسجلة",
    );
  }
  decisionLabel = decision.actionType;

  const policyFacts = policyClaimFacts(context.policies, context.regions);
  const regionsAsFacts = Object.fromEntries(context.regions.map((item) => [item.name, item.price]));
  const servicesStorePolicies = {
    storePhones: policyFacts.phones,
    defaultDeliveryPromise: policyFacts.deliveryPromise,
    shippingFeeByGovernorate: regionsAsFacts,
    defaultShippingFee: 0,
    returnWindowDays: 0,
    trustedStatements: policyFacts.trustedStatements ?? [],
  };
  const isOrderCommitAuthorized =
    decision.actionType === "commit_order_request" &&
    decision.isOrderDataComplete &&
    explicitConfirmationReceived;
  const orders = createOrdersService({
    db: adminDb,
    mode: params.mode,
    system: context.system ?? "",
    ...(params.versionId ? { versionId: params.versionId } : {}),
    product: matchedProduct,
    variant,
    region,
    unitPrice: approvedUnitPrice,
    permitCommit: isOrderCommitAuthorized,
    ...(dependencies.orders ? { injected: dependencies.orders } : {}),
  });
  const snapshots = toSnapshots(context.products, matchedProduct, approvedUnitPrice);
  const execution = await (
    await import("@/core/defined-cards/execution-engine")
  ).executeStageFive(
    {
      decision,
      workspaceId: params.workspaceId,
      conversationId: params.conversationId,
      ...(params.customerId ? { customerId: params.customerId } : {}),
      intendedProductHint: matchedProduct?.name ?? null,
    },
    { orders, storePolicies: servicesStorePolicies, catalogProducts: snapshots },
  );
  orderCommitted =
    execution.orderResult !== null &&
    decision.actionType === "commit_order_request" &&
    params.mode === "live";
  const quantity =
    entities.order.quantity && entities.order.quantity > 0 ? entities.order.quantity : undefined;
  const expectedTotal =
    matchedProduct && approvedUnitPrice !== null && region && quantity
      ? orderAmounts(approvedUnitPrice, quantity, region.price).total
      : undefined;
  factPack = sanitizeFacts(execution.factPack, {
    databaseFacts: policyFacts,
    products: context.products,
    regions: context.regions,
    ...(region ? { regionPrice: region.price } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
    ...(expectedTotal !== undefined ? { expectedTotal } : {}),
    orderResult: execution.orderResult,
  });

  if (decision.actionType === "escalate_to_human") {
    return {
      outcome: "human",
      reply: HUMAN_REPLY,
      intent,
      confidence,
      primaryCard,
      helperCards,
      decision: decision.actionType,
      factPack,
      attachments,
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }

  if (wantsImages(params.messageText) && matchedProduct) {
    attachments = imageAttachments(
      pickImages(
        { images: matchedProduct.images ?? [] },
        variant ? { image: variant.image ?? null } : null,
      ),
    );
  }

  const drafter = dependencies.drafter ?? createAiDrafter(scope, `dc:${messageKey}`);
  const draftRequest = buildDraftRequest({
    systemBlock: assembled.formattedSystemPromptBlock,
    tone: context.tone,
    decision,
    factPack,
    messageText: params.messageText,
    recent: recentForModel,
    entities,
    matchedProduct,
  });
  const drafted = stripLinks((await drafter.draft(draftRequest)).text).trim();
  let candidate = drafted;
  if (
    decision.actionType === "summarize_order_for_confirmation" &&
    matchedProduct &&
    region &&
    approvedUnitPrice !== null
  ) {
    const summary = buildOrderSummary({
      product: matchedProduct,
      variant,
      entities,
      region,
      unitPrice: approvedUnitPrice,
    });
    const quantity =
      entities.order.quantity && entities.order.quantity > 0 ? entities.order.quantity : 1;
    const amounts = orderAmounts(approvedUnitPrice, quantity, region.price);
    const requiredValues = [
      matchedProduct.name,
      variant?.name ?? "",
      entities.contact.recipientName ?? "",
      entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "",
      region.name,
      entities.shipping.streetAddress ?? entities.shipping.rawAddressText ?? "",
      String(quantity),
      `${money(approvedUnitPrice)} جنيه`,
      `${money(amounts.shipping)} جنيه`,
      `${money(amounts.total)} جنيه`,
    ];
    const normalizedDraft = normalize(drafted);
    if (
      !requiredValues
        .filter((value) => value.trim())
        .every((value) => normalizedDraft.includes(normalize(value))) ||
      !normalize(drafted).includes("اكد")
    ) {
      candidate = summary;
    }
  }

  const firstCheck = verifyClaims(candidate, factPack);
  issues = firstCheck.issues.map((issue) => ({
    kind: issue.kind,
    value: issue.value,
    action: issue.action,
  }));
  let verifiedText = firstCheck.text;
  if (!firstCheck.ok) {
    const repaired = verifyClaims(firstCheck.text, factPack);
    if (!repaired.ok) {
      return {
        outcome: "fallback",
        reply: FALLBACK,
        intent,
        confidence,
        primaryCard,
        helperCards,
        decision: decision.actionType,
        factPack,
        attachments: [],
        issues,
        totalMs: Date.now() - started,
        orderCommitted,
      };
    }
    verifiedText = repaired.text;
  }
  if (!verifiedText.trim()) {
    return {
      outcome: "fallback",
      reply: FALLBACK,
      intent,
      confidence,
      primaryCard,
      helperCards,
      decision: decision.actionType,
      factPack,
      attachments: [],
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }

  outcome = decision.actionType === "clarify_details" ? "clarify" : "reply";
  reply = verifiedText;
  if (execution.executionStatus === "failed" && decision.actionType === "commit_order_request") {
    outcome = "human";
    reply = HUMAN_REPLY;
  }
  if (decision.actionType === "commit_order_request" && !orderCommitted) {
    outcome = "human";
    reply = HUMAN_REPLY;
  }
  return {
    outcome,
    reply,
    intent,
    confidence,
    primaryCard,
    helperCards,
    decision: decision.actionType,
    factPack,
    attachments: outcome === "reply" ? attachments : [],
    issues,
    totalMs: Date.now() - started,
    orderCommitted,
  };
}

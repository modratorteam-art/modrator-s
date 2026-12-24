import { streamText } from "ai";
import { z } from "zod";
import { extractJson } from "@/core/ai/json";
import { normalizeEgyptianArabic } from "@/core/defined-cards/intent-context";
import {
  CLARIFY_REPLY,
  CLARIFY_BOTH_REPLY,
  CLARIFY_INTENT_REPLY,
  CLARIFY_PRODUCT_REPLY,
  DRAFT_RULES,
  FALLBACK_REPLY as FALLBACK,
  HUMAN_REPLY,
  buildClassifierInstructions,
  buildPlannerInstructions,
  buildDecisionInstructions,
  DECISION_PROMPT_TEMPLATE,
  REQUESTABLE_DATA_KEYS,
} from "@/core/defined-cards/prompts";
import { routeCustomerIntent, type IntentRoutingResult } from "@/core/defined-cards/intent-router";
import {
  classifyCustomerIntent,
  evaluateRoutingGate,
} from "@/core/defined-cards/intent-classifier";
import { planExecution } from "@/core/defined-cards/execution-planner";
import { analyzeAndExtractStageThree } from "@/core/defined-cards/extraction-analysis";
import { consolidateEntities } from "@/core/defined-cards/entity-consolidator";
import { extractUniversalEntities } from "@/core/defined-cards/entity-extractor";
import { assembleCards } from "@/core/defined-cards/card-assembler";
import { getAllowedHelperCards, getCardDefinition, isValidCardId } from "@/core/defined-cards/registry";
import {
  DEFINED_CARD_IDS,
  INTENT_IDS,
  MAX_HELPER_CARDS,
  type ActionDecision,
  type CardId,
  type CatalogProductSnapshot,
  type ClassifierProductCandidate,
  type IIntentClassifierModel,
  type ReceptionOutput,
  type StoreCardContent,
  type UniversalExtractedEntities,
} from "@/core/defined-cards/types";
import type { Attachment } from "@/core/media";
import { extractPricesFromText, normalizeDigits, verifyClaims, type FactPack } from "@/core/runtime/claims";
import { FACTS_GUARD } from "@/core/runtime/instructions";
import type { ResolvedShipping, ShippingRegion } from "@/core/runtime/store-policies";
import {
  decidePricing,
  findVariant,
  type CatalogProduct,
  type CatalogVariant,
} from "@/core/runtime/catalog";
import {
  normalizeOrderPhone,
  orderAmounts,
  orderRegion,
  orderStateSchema,
} from "@/core/runtime/order";
import { imageAttachments, pickImages, stripLinks } from "@/core/runtime/images";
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
  messageCreatedAt?: string;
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

type PricingPath = "C03" | "C09" | "C08" | "K11";

export interface PreparedDraftStage {
  kind: "ready" | "early";
  messageId?: string;
  messageText: string;
  messageCreatedAt?: string;
  mode: PipelineParams["mode"];
  startedAt: number;
  intent: string;
  confidence: number;
  primaryCard: string;
  helperCards: string[];
  decision: ActionDecision;
  factPack: FactPack;
  attachments: Attachment[];
  issues: PipelineResult["issues"];
  entities: UniversalExtractedEntities;
  recentForModel: Array<{ role: string; text: string }>;
  systemBlock: string;
  system: string | null;
  matchedProduct: CatalogProduct | null;
  variant: CatalogVariant | null;
  region: ShippingRegion | null;
  shipping: ResolvedShipping;
  approvedUnitPrice: number | null;
  pricingPath: PricingPath | null;
  priceOptions: string[];
  pricingNeedsHuman: boolean;
  missingOrderFields: string[];
  missingFieldsForDraft: string[];
  needsVariantSelection: boolean;
  orderDataComplete: boolean;
  canCommitOrder: boolean;
  databaseFacts: FactPack;
  products: CatalogProduct[];
  regions: ShippingRegion[];
  servicesStorePolicies: { storePhones: string[]; defaultDeliveryPromise: string | null; shippingFeeByGovernorate: Record<string, number>; defaultShippingFee: number; returnWindowDays: number; trustedStatements: string[] };
  earlyResult?: PipelineResult;
}

export interface DraftRequest {
  instructions: string;
  prompt: string;
}

export interface PlannerInput {
  messageText: string;
  recentMessages: Array<{ direction: string; body: string }>;
  primaryIntent: string;
  primaryCardId: CardId;
  primaryCardNameAr: string;
  primaryCardInstructions: string;
  matchedProduct: { id: string; name: string } | null;
  helperCardCandidates: Array<{ id: CardId; nameAr: string; description: string }>;
}

export interface PlannerOutput {
  requestedData: string[];
  helperCardIds: CardId[];
  wantsProductImages: boolean;
  extractedFields: {
    recipientName: string | null; phoneNumber: string | null; shippingAddress: string | null;
    governorate: string | null; quantity: number | null; variantHint: string | null;
    complaintDetails: string | null; orderTrackingNumber: string | null;
  };
  planningReason: string;
}

export type DecisionOutput = {
  decision: "answer_inquiry" | "collect_order_data" | "commit_order_request" | "track_order_status" | "clarify_details" | "escalate_to_human";
  requiredNextStep: string; missingDataFields: string[]; reason: string; escalationReason: string | null;
};

export interface PipelineDependencies {
  classifier?: IIntentClassifierModel;
  planner?: { plan(input: PlannerInput): Promise<PlannerOutput> };
  decider?: { decide(input: { instructions: string; prompt: string }): Promise<DecisionOutput> };
  drafter?: { draft(request: DraftRequest): Promise<{ text: string }> };
  orders?: IOrderExecutionService;
  prepareOnly?: boolean;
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

const EMPTY_FACTS: FactPack = {
  prices: [],
  numbers: [],
  phones: [],
  trustedStatements: [],
  deliveryPromise: null,
};

const extractedFieldsSchema = z.object({
  recipientName: z.string().max(160).nullable(), phoneNumber: z.string().max(40).nullable(),
  shippingAddress: z.string().max(320).nullable(), governorate: z.string().max(120).nullable(),
  quantity: z.number().int().min(1).max(999).nullable(), variantHint: z.string().max(160).nullable(),
  complaintDetails: z.string().max(500).nullable(), orderTrackingNumber: z.string().max(120).nullable(),
});

const plannerOutputSchema = z.object({
  requestedData: z.array(z.enum(REQUESTABLE_DATA_KEYS)).max(REQUESTABLE_DATA_KEYS.length),
  helperCardIds: z.array(z.string().max(80)).max(MAX_HELPER_CARDS),
  wantsProductImages: z.boolean(), extractedFields: extractedFieldsSchema, planningReason: z.string().max(1000),
});

const decisionOutputSchema = z.object({
  decision: z.enum(["answer_inquiry", "collect_order_data", "commit_order_request", "track_order_status", "clarify_details", "escalate_to_human"]),
  requiredNextStep: z.string().max(500), missingDataFields: z.array(z.string().max(120)).max(20),
  reason: z.string().max(1000), escalationReason: z.string().max(500).nullable(),
});

const classifierSchema = z.object({
  primaryIntent: z.enum([...INTENT_IDS, "clarification_needed"] as [string, ...string[]]), confidence: z.number().min(0).max(1),
  productId: z.string().max(120).nullable(), productConfidence: z.number().min(0).max(1),
  routingDecision: z.enum(["route_to_intent", "route_to_inquiry"]), inquiryType: z.enum(["clarify_product", "clarify_intent", "clarify_both"]).nullable(),
  customerGoal: z.string().max(500), sentiment: z.enum(["positive", "neutral", "frustrated", "urgent"]),
  matchedSignals: z.array(z.string().max(120)).max(20), clarificationReason: z.enum(["ambiguous_intent", "ambiguous_product", "conflicting_signals", "insufficient_context"]).nullable().optional(),
});

const draftOutputSchema = z.object({ reply: z.string().max(4000) });

export function logAiValidationIssue(node: "I01" | "P00" | "D01" | "R02", reason: string, rawText: string, extra?: Record<string, unknown>): void {
  console.warn("[defined-cards][ai-validation]", { node, reason, rawSnippet: rawText.slice(0, 300), ...(extra ?? {}) });
}

export function clamp01(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) ? Math.max(0, Math.min(1, number)) : null;
}

export function toNullableString(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || ["null", "none", "n/a"].includes(trimmed.toLowerCase())) return null;
  return trimmed.slice(0, max);
}

export function toPositiveIntOrNull(value: unknown): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isInteger(number) && number >= 1 && number <= 999 ? number : null;
}

export function toFlexibleBoolean(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value !== "string") return false;
  return ["true", "yes", "نعم", "1"].includes(value.trim().toLowerCase());
}

export function toFlexibleStringArray(value: unknown, maxItems: number, maxLen: number): string[] {
  const values = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  return values.filter((item): item is string => typeof item === "string").map((item) => item.trim().slice(0, maxLen)).filter(Boolean).slice(0, maxItems);
}

type RawObject = Record<string, unknown>;
const asRawObject = (value: unknown): RawObject => value && typeof value === "object" && !Array.isArray(value) ? value as RawObject : {};

export function normalizeAndParseClassifier(rawText: string, catalogProductIds: string[]): ReceptionOutput extends never ? never : {
  primaryIntent: (typeof INTENT_IDS)[number] | "clarification_needed"; confidence: number; productId: string | null; productConfidence: number; routingDecision: "route_to_intent" | "route_to_inquiry"; inquiryType: "clarify_product" | "clarify_intent" | "clarify_both" | null; customerGoal: string; sentiment: "positive" | "neutral" | "frustrated" | "urgent"; matchedSignals: string[]; clarificationReason?: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
} | null {
  let raw: unknown;
  try { raw = extractJson(rawText); } catch { logAiValidationIssue("I01", "INVALID_JSON", rawText); return null; }
  const value = asRawObject(raw);
  const primaryIntent = (toNullableString(value["primaryIntent"] ?? value["intent"], 80)?.toLowerCase() ?? "clarification_needed") as (typeof INTENT_IDS)[number] | "clarification_needed";
  const productId = toNullableString(value["productId"], 120);
  const intentValue = clamp01(value["confidence"]) ?? 0;
  const productConfidence = productId === null ? 0 : (clamp01(value["productConfidence"]) ?? 0);
  const sentimentMap: Record<string, "positive" | "neutral" | "frustrated" | "urgent"> = { angry: "frustrated", negative: "frustrated", upset: "frustrated", happy: "positive", excited: "positive", calm: "neutral" };
  const sentimentRaw = toNullableString(value["sentiment"], 30)?.toLowerCase() ?? "neutral";
  const sentiment = sentimentMap[sentimentRaw] ?? (["positive", "neutral", "frustrated", "urgent"].includes(sentimentRaw) ? sentimentRaw : "neutral") as "positive" | "neutral" | "frustrated" | "urgent";
  const reasonRaw = toNullableString(value["clarificationReason"], 50)?.toLowerCase();
  const clarificationReason: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context" | null = ["ambiguous_intent", "ambiguous_product", "conflicting_signals", "insufficient_context"].includes(reasonRaw ?? "") ? reasonRaw as "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context" : null;
  const parsed = { primaryIntent, confidence: intentValue, productId, productConfidence, ...evaluateRoutingGate({ primaryIntent: primaryIntent as (typeof INTENT_IDS)[number] | "clarification_needed", intentConfidence: intentValue, productId, productConfidence, catalogProductIds }), customerGoal: toNullableString(value["customerGoal"], 500) ?? "تحديد طلب العميل", sentiment, matchedSignals: toFlexibleStringArray(value["matchedSignals"], 20, 120), ...(clarificationReason ? { clarificationReason } : {}) };
  const checked = classifierSchema.safeParse(parsed);
  if (!checked.success) { logAiValidationIssue("I01", "INVALID_OUTPUT", rawText, { issues: checked.error.issues }); return null; }
  return parsed;
}

export function normalizeAndParsePlanner(rawText: string): PlannerOutput {
  let raw: unknown; try { raw = extractJson(rawText); } catch (error) { logAiValidationIssue("P00", "INVALID_OUTPUT", rawText); throw error; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) { logAiValidationIssue("P00", "INVALID_OUTPUT", rawText); throw new Error("P00_INVALID_OUTPUT"); }
  const value = asRawObject(raw);
  const requestedRaw = toFlexibleStringArray(value["requestedData"], REQUESTABLE_DATA_KEYS.length, 80);
  const requestedData = [...new Set(requestedRaw.filter((item): item is PlannerOutput["requestedData"][number] => (REQUESTABLE_DATA_KEYS as readonly string[]).includes(item)))];
  const helperRaw = toFlexibleStringArray(value["helperCardIds"], 20, 80);
  const helperCardIds = [...new Set(helperRaw.filter(isValidCardId))].slice(0, MAX_HELPER_CARDS) as CardId[];
  if (requestedData.length !== requestedRaw.length || helperCardIds.length !== helperRaw.length) logAiValidationIssue("P00", "FILTERED_INVALID_ITEMS", rawText, { droppedRequestedData: requestedRaw.length - requestedData.length, droppedHelperCardIds: helperRaw.length - helperCardIds.length });
  const fields = asRawObject(value["extractedFields"]);
  const normalized: PlannerOutput = { requestedData, helperCardIds, wantsProductImages: toFlexibleBoolean(value["wantsProductImages"]), extractedFields: { recipientName: toNullableString(fields["recipientName"], 160), phoneNumber: toNullableString(fields["phoneNumber"], 40), shippingAddress: toNullableString(fields["shippingAddress"], 320), governorate: toNullableString(fields["governorate"], 120), quantity: toPositiveIntOrNull(fields["quantity"]), variantHint: toNullableString(fields["variantHint"], 160), complaintDetails: toNullableString(fields["complaintDetails"], 500), orderTrackingNumber: toNullableString(fields["orderTrackingNumber"], 120) }, planningReason: toNullableString(value["planningReason"], 1000) ?? "" };
  plannerOutputSchema.parse(normalized);
  return normalized;
}

export function normalizeAndParseDecider(rawText: string): DecisionOutput {
  let raw: unknown; try { raw = extractJson(rawText); } catch (error) { logAiValidationIssue("D01", "INVALID_OUTPUT", rawText); throw error; }
  const value = asRawObject(raw);
  const decision = toNullableString(value["decision"], 80)?.toLowerCase();
  const allowed = ["answer_inquiry", "collect_order_data", "commit_order_request", "track_order_status", "clarify_details", "escalate_to_human"];
  if (!decision || !allowed.includes(decision)) { logAiValidationIssue("D01", "INVALID_OUTPUT", rawText, { decision }); throw new Error("D01_INVALID_OUTPUT"); }
  return decisionOutputSchema.parse({ decision, requiredNextStep: toNullableString(value["requiredNextStep"], 500) ?? "", missingDataFields: toFlexibleStringArray(value["missingDataFields"], 20, 120), reason: toNullableString(value["reason"], 1000) ?? "", escalationReason: toNullableString(value["escalationReason"], 500) });
}

export function parseDraftReply(rawText: string): string | null {
  try {
    const parsed = draftOutputSchema.safeParse(extractJson(rawText));
    if (!parsed.success || !parsed.data.reply.trim()) { logAiValidationIssue("R02", "INVALID_DRAFT_OUTPUT", rawText); return null; }
    return parsed.data.reply.trim();
  } catch {
    const trimmed = rawText.trim();
    if (trimmed && !trimmed.startsWith("{") && !trimmed.startsWith("[")) { logAiValidationIssue("R02", "PLAIN_TEXT_FALLBACK", rawText); return trimmed; }
    logAiValidationIssue("R02", "INVALID_DRAFT_OUTPUT", rawText); return null;
  }
}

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

function extractRegionDetails(row: Record<string, unknown>): Record<string, unknown> {
  const details = Object.fromEntries(
    Object.entries(row).filter(([key]) => key !== "workspace_id" && key !== "system"),
  ) as Record<string, unknown>;
  const price = asNumber(row["price"]);
  if (typeof price === "number" && Number.isFinite(price) && price >= 0) {
    details["price"] = price;
  } else {
    delete details["price"];
  }
  return details;
}

function resolveShippingDecision(params: {
  requestedRegion: string | null;
  matchedRegion: ShippingRegion | null;
  defaultShippingFee: number | null;
}): ResolvedShipping {
  if (
    params.matchedRegion &&
    Number.isFinite(params.matchedRegion.price) &&
    params.matchedRegion.price >= 0
  ) {
    return {
      source: "region",
      requestedRegion: params.requestedRegion,
      matchedRegionName: params.matchedRegion.name,
      fee: params.matchedRegion.price,
      details:
        params.matchedRegion.details ?? {
          name: params.matchedRegion.name,
          price: params.matchedRegion.price,
        },
    };
  }
  if (
    typeof params.defaultShippingFee === "number" &&
    Number.isFinite(params.defaultShippingFee) &&
    params.defaultShippingFee >= 0
  ) {
    return {
      source: "default",
      requestedRegion: params.requestedRegion,
      matchedRegionName: null,
      fee: params.defaultShippingFee,
      details: { defaultShippingFee: params.defaultShippingFee },
    };
  }
  return {
    source: "missing",
    requestedRegion: params.requestedRegion,
    matchedRegionName: null,
    fee: null,
    details: null,
  };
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
      operation: "defined_cards_run",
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
  catalogProducts: ClassifierProductCandidate[],
  receptionCardInstructions: string,
): IIntentClassifierModel {
  return {
    async classify(context) {
      const instructions = buildClassifierInstructions(catalogProducts, receptionCardInstructions);
      const prompt = JSON.stringify(
        {
          currentMessage: context.text,
          recentMessages: context.recentMessages.slice(-10),
        },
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
        // فشل تقني في I01: لا مصنف كلمات بديلاً؛ حالة توضيح تقنية تحوّل المسار بأمان إلى بشري.
        return {
          primaryIntent: "clarification_needed",
          confidence: 0,
          productId: null,
          productConfidence: 0,
          routingDecision: "route_to_inquiry",
          inquiryType: "clarify_both",
          customerGoal: "تعذر فهم الرسالة بسبب عطل تقني في خدمة التصنيف",
          sentiment: "neutral",
          intendedProductHint: null,
          matchedSignals: ["I01_UNAVAILABLE"],
          clarificationReason: "insufficient_context",
        };
      }
      const parsed = normalizeAndParseClassifier(rawText, catalogProducts.map((product) => product.id));
      if (!parsed) {
        return {
          primaryIntent: "clarification_needed",
          confidence: 0,
          productId: null,
          productConfidence: 0,
          routingDecision: "route_to_inquiry",
          inquiryType: "clarify_both",
          customerGoal: "تعذر تحليل مخرجات التصنيف",
          sentiment: "neutral",
          intendedProductHint: null,
          matchedSignals: ["I01_INVALID_OUTPUT"],
          clarificationReason: "insufficient_context",
        };
      }
      const value = parsed;
      const routing = evaluateRoutingGate({
        primaryIntent: value["primaryIntent"] as ReceptionOutput["status"] extends never
          ? never
          : (typeof INTENT_IDS)[number] | "clarification_needed",
        intentConfidence: value["confidence"],
        productId: value["productId"],
        productConfidence: value["productConfidence"],
        catalogProductIds: catalogProducts.map((product) => product.id),
      });
      const matchedProduct = catalogProducts.find((product) => product.id === value["productId"]);
      return {
        primaryIntent: value["primaryIntent"] as (typeof INTENT_IDS)[number] | "clarification_needed",
        confidence: value["confidence"],
        productId: value["productId"],
        productConfidence: value["productConfidence"],
        routingDecision: routing.routingDecision,
        inquiryType: routing.inquiryType,
        customerGoal: value["customerGoal"],
        sentiment: value["sentiment"],
        intendedProductHint: matchedProduct?.name ?? null,
        matchedSignals: value["matchedSignals"],
        ...(value["clarificationReason"] ? { clarificationReason: value["clarificationReason"] } : {}),
      };
    },
  };
}

function createAiPlanner(scope: BillScope, keyBase: string): NonNullable<PipelineDependencies["planner"]> {
  return { async plan(input) {
    const instructions = buildPlannerInstructions({ primaryIntent: input.primaryIntent, primaryCardNameAr: input.primaryCardNameAr, primaryCardInstructions: input.primaryCardInstructions, helperCards: input.helperCardCandidates.map((card) => ({ id: card.id, nameAr: card.nameAr, description: card.description })) });
    const raw = await aiText(scope, `${keyBase}:plan`, instructions, JSON.stringify(input), { input: 2400, output: 700 });
    const parsed = normalizeAndParsePlanner(raw);
    return {
      ...parsed,
      helperCardIds: parsed.helperCardIds.filter(isValidCardId),
    };
  } };
}

function createAiDecider(scope: BillScope, keyBase: string): NonNullable<PipelineDependencies["decider"]> {
  return { async decide(input) {
    const raw = await aiText(scope, `${keyBase}:decide`, input.instructions, input.prompt, { input: 3000, output: 500 });
    return normalizeAndParseDecider(raw);
  } };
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
  selectedVariant: CatalogVariant | null,
  pricingPath: PricingPath | null,
): CatalogProductSnapshot[] {
  return products.map((product) => {
    if (matched?.id === product.id) {
      if (pricingPath === "C03") {
        return {
          productId: product.id,
          productName: product.name,
          basePrice: approvedUnitPrice,
          variants: [],
        };
      }
      if (pricingPath === "C09") {
        return {
          productId: product.id,
          productName: product.name,
          basePrice: approvedUnitPrice,
          variants: selectedVariant
            ? [{ id: selectedVariant.id ?? "", name: selectedVariant.name, price: selectedVariant.price }]
            : [],
        };
      }
      // C08 / K11 / null: لا سعر منتج معتمد بعد
      return {
        productId: product.id,
        productName: product.name,
        basePrice: null,
        variants: [],
      };
    }
    return {
      productId: product.id,
      productName: product.name,
      basePrice: product.price,
      variants: product.variants.map((variant) => ({
        id: variant.id ?? "",
        name: variant.name,
        price: variant.price,
      })),
    };
  });
}

function normalizeAssistantMessages(
  messages: PipelineParams["recentMessages"],
): Array<{ role: string; text: string }> {
  return (messages ?? []).map((message) => ({
    role: message.direction === "outbound" ? "assistant" : "customer",
    text: message.body,
  }));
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
  return `ملخص طلبك: ${productName}، العدد ${quantity}. سعر القطعة ${money(params.unitPrice)} جنيه، الشحن ${money(amounts.shipping)} جنيه، والإجمالي ${money(amounts.total)} جنيه. المستلم ${params.entities.contact.recipientName}، رقم الموبايل ${params.entities.contact.normalizedPhone ?? params.entities.contact.phoneNumber}، العنوان ${params.region.name}، ${params.entities.shipping.streetAddress ?? params.entities.shipping.rawAddressText}.`;
}

function sanitizeFacts(
  facts: FactPack,
  params: {
    databaseFacts: FactPack;
    approvedUnitPrice?: number | null;
    regionPrice?: number;
    quantity?: number;
    expectedTotal?: number;
    orderResult?: OrderResult | null;
  },
): FactPack {
  const knownPrices = new Set<number>([...params.databaseFacts.prices]);
  if (typeof params.approvedUnitPrice === "number" && params.approvedUnitPrice > 0) {
    knownPrices.add(params.approvedUnitPrice);
  }
  if (typeof params.regionPrice === "number") {
    knownPrices.add(params.regionPrice);
  }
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
  decision: ActionDecision;
  factPack: FactPack;
  messageText: string;
  recent: Array<{ role: string; text: string }>;
  entities: UniversalExtractedEntities;
  matchedProduct: CatalogProduct | null;
  pricingPath: PricingPath | null;
  approvedUnitPrice: number | null;
  selectedVariant: CatalogVariant | null;
  shipping: ResolvedShipping;
  orderState: {
    committed: boolean;
    missingFields: string[];
    needsVariantSelection: boolean;
    variantOptions: string[];
    needsShippingRegion: boolean;
    priceMissing: boolean;
  };
}): DraftRequest {
  const productInfo = params.matchedProduct
    ? {
        id: params.matchedProduct.id,
        name: params.matchedProduct.name,
        description: params.matchedProduct.description ?? null,
      }
    : null;
  const priceLabel =
    params.pricingPath === "C03"
      ? "السعر الأساسي للمنتج"
      : params.pricingPath === "C09" && params.selectedVariant
        ? `سعر المتغير: ${params.selectedVariant.name}`
        : null;
  const pricing = {
    path: params.pricingPath,
    approvedUnitPrice: params.approvedUnitPrice,
    priceLabel,
    selectedVariant:
      params.pricingPath === "C09" && params.selectedVariant
        ? { name: params.selectedVariant.name, price: params.selectedVariant.price }
        : null,
    shippingFee: params.shipping.fee,
    shippingSource: params.shipping.source,
    shippingLabel:
      params.shipping.source === "region"
        ? `سعر الشحن لمحافظة ${params.shipping.matchedRegionName}`
        : params.shipping.source === "default"
          ? "سعر الشحن الافتراضي للمتجر"
          : null,
    shippingDetails: params.shipping.details,
  };
  const prompt = [
    `القرار المطلوب: ${params.decision.actionType}`,
    `الهدف: ${params.decision.requiredNextStep}`,
    params.decision.missingDataFields.length
      ? `البيانات الناقصة: ${params.decision.missingDataFields.join("، ")}`
      : "",
    `FactPack المسموح: ${JSON.stringify(params.factPack)}`,
    `orderState: ${JSON.stringify(params.orderState)}`,
    `المنتج المطابق من الكتالوج: ${JSON.stringify(productInfo)}`,
    `pricing المعتمد: ${JSON.stringify(pricing)}`,
    `حسم الشحن: ${JSON.stringify(params.shipping)}`,
    `تمييز الأرقام: سعر المنتج المعتمد هو pricing.approvedUnitPrice فقط (${priceLabel ?? "غير محدد"})، وتكلفة الشحن هي pricing.shippingFee (${pricing.shippingLabel ?? "غير محدد"}) منفصلة عن سعر المنتج؛ إذا كان pricing.shippingSource === "default" فهذا سعر الشحن الافتراضي المعتمد للمتجر ويُذكر صراحة للعميل، وإذا كان "region" فاذكر تفاصيل الشحن الواردة في pricing.shippingDetails ولا تخلط بينهما أو مع الإجمالي.`,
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
    instructions: [params.systemBlock, DRAFT_RULES, FACTS_GUARD].filter(Boolean).join("\n\n"),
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
  defaultShippingFee: number | null;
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
  const [cards, productsResult] = await Promise.all([
    getOrSeedStoreCards(db, workspaceId),
    db
      .from("catalog_items")
      .select("id,name")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .limit(200),
  ]);
  if (productsResult.error) throw new Error(productsResult.error.message);
  return {
    system,
    cards,
    products: (productsResult.data ?? []).map((row: { id: string; name: string }) => ({ id: row.id, name: row.name, price: null, variants: [], images: [], description: null })),
    regions: [] as ShippingRegion[],
    defaultShippingFee: null,
  };
}

async function legacyDefinedCardsPipeline(
  adminDb: any,
  params: PipelineParams,
  dependencies: PipelineDependencies = {},
): Promise<PipelineResult | PreparedDraftStage> {
  const started = Date.now();
  const recent = params.recentMessages ?? [];
  const recentForModel = normalizeAssistantMessages(recent);
  let orderCommitted = false;
  let reply = FALLBACK;
  let outcome: PipelineResult["outcome"] = "fallback";
  let intent = "clarification_needed";
  let confidence = 0;
  let primaryCard = "card_customer_reception";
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
  const receptionCard = context.cards.find((card) => card.cardId === "card_customer_reception");
  const receptionCardInstructions = receptionCard?.isActive ? receptionCard.instructions : "";
  const catalogProductCandidates = context.products.map((product) => ({
    id: product.id,
    name: product.name,
  }));
  const helperCardCandidates = getAllowedHelperCards()
    .filter((card) => context.cards.some((stored) => stored.cardId === card.id && stored.isActive))
    .map((card) => ({ id: card.id, nameAr: card.nameAr }));
  const messageKey = params.messageId ?? `${params.conversationId}:${crypto.randomUUID()}`;
  const classifier =
    dependencies.classifier ??
    createAiClassifier(
      scope,
      `dc:${messageKey}`,
      catalogProductCandidates,
      receptionCardInstructions,
    );
  let classifierProductHint: string | null = null;
  let classifierProductId: string | null = null;
  const capturingClassifier: IIntentClassifierModel = {
    async classify(value) {
      const result = await classifier.classify(value);
      classifierProductHint = result.intendedProductHint;
      classifierProductId = result.productId;
      return result;
    },
  };
  const reception = await classifyCustomerIntent({
    text: params.messageText,
    recentMessages: recentForModel,
    model: capturingClassifier,
    receptionCardInstructions,
    catalogProducts: catalogProductCandidates,
  });
  intent = reception.status === "resolved" ? reception.primaryIntent : "clarification_needed";
  confidence = reception.confidence;

  let routing: IntentRoutingResult;
  if (reception.status === "clarification_needed") {
    const isTechnicalFailure = (reception.evidence.matchedSignals ?? []).some((signal) =>
      signal.startsWith("I01_"),
    );
    const clarifyText = isTechnicalFailure
      ? HUMAN_REPLY
      : reception.inquiryType === "clarify_product"
        ? CLARIFY_PRODUCT_REPLY
        : reception.inquiryType === "clarify_intent"
          ? CLARIFY_INTENT_REPLY
          : reception.inquiryType === "clarify_both"
            ? CLARIFY_BOTH_REPLY
            : CLARIFY_REPLY;
    decisionLabel = "clarify_details";
    return {
      outcome: "human",
      reply: clarifyText,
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
  routing = routeCustomerIntent({ reception, rawText: params.messageText });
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
      primaryCard: primaryId ?? "card_customer_reception",
      helperCards,
      decision: "escalate_to_human",
      factPack,
      attachments,
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }

  const matchedProductForPlan = classifierProductId ? context.products.find((product) => product.id === classifierProductId) ?? null : null;
  const planner = dependencies.planner ?? createAiPlanner(scope, `dc:${messageKey}`);
  let planned: PlannerOutput;
  try {
    planned = await planner.plan({ messageText: params.messageText, recentMessages: recent, primaryIntent: intent, primaryCardId: primaryId, primaryCardNameAr: getCardDefinition(primaryId).nameAr, primaryCardInstructions: context.cards.find((card) => card.cardId === primaryId)?.instructions ?? "", matchedProduct: matchedProductForPlan ? { id: matchedProductForPlan.id, name: matchedProductForPlan.name } : null, helperCardCandidates: getAllowedHelperCards().filter((card) => card.id !== primaryId && helperCardCandidates.some((candidate) => candidate.id === card.id)).map((card) => ({ id: card.id, nameAr: card.nameAr, description: card.description })) });
  } catch {
    return { outcome: "human", reply: HUMAN_REPLY, intent, confidence, primaryCard, helperCards, decision: "escalate_to_human", factPack, attachments, issues, totalMs: Date.now() - started, orderCommitted };
  }
  const needsProductDetails = planned.requestedData.some((key) => ["product_details", "variants_and_price", "product_images"].includes(key));
  if (needsProductDetails && matchedProductForPlan) {
    const detailResult = await adminDb.from("catalog_items").select("id,name,price,description,image_url,image_urls,item_variants(id,name,price,stock,status,image_url)").eq("workspace_id", params.workspaceId).eq("system", context.system).eq("id", matchedProductForPlan.id).maybeSingle();
    if (detailResult.error) throw new Error(detailResult.error.message);
    if (detailResult.data) context.products = toCatalogProducts([detailResult.data as CatalogRow]);
  }
  const plan = planExecution(routing.reception, { candidateHelpers: planned.helperCardIds, availableCards: activeCards });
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
    signals: { ...analysis.entities.signals },
  };

  // دمج استخراج P00 للرسالة الحالية دون استبدال قيمة صالحة سابقة بـ null.
  const ef = planned.extractedFields;
  if (ef.recipientName?.trim()) entities.contact.recipientName = ef.recipientName.trim();
  if (ef.phoneNumber?.trim()) {
    const rawPhone = ef.phoneNumber.trim();
    entities.contact.phoneNumber = rawPhone;
    const normalizedPhone = normalizeOrderPhone(rawPhone);
    if (normalizedPhone) entities.contact.normalizedPhone = normalizedPhone;
  }
  if (ef.shippingAddress?.trim()) {
    const address = ef.shippingAddress.trim();
    entities.shipping.streetAddress = address;
    if (!entities.shipping.rawAddressText) entities.shipping.rawAddressText = address;
  }
  if (ef.governorate?.trim()) entities.shipping.governorate = ef.governorate.trim();
  if (typeof ef.quantity === "number" && Number.isInteger(ef.quantity) && ef.quantity > 0)
    entities.order.quantity = ef.quantity;
  if (ef.variantHint?.trim()) entities.order.variantHint = ef.variantHint.trim();
  if (ef.complaintDetails?.trim()) entities.signals.complaintDetails = ef.complaintDetails.trim();
  if (ef.orderTrackingNumber?.trim())
    entities.signals.orderTrackingNumber = ef.orderTrackingNumber.trim();

  const rawRegion =
    entities.shipping.governorate?.trim() || entities.shipping.city?.trim() || null;
  if (planned.requestedData.includes("shipping_regions")) {
    const workspaceResult = await adminDb
      .from("workspaces")
      .select("default_shipping_fee")
      .eq("id", params.workspaceId)
      .maybeSingle();
    if (workspaceResult.error) throw new Error(workspaceResult.error.message);
    context.defaultShippingFee = asNumber(workspaceResult.data?.default_shipping_fee);
    if (rawRegion) {
      const regionsResult = await adminDb
        .from("shipping_regions")
        .select("*")
        .eq("workspace_id", params.workspaceId)
        .eq("system", context.system)
        .order("name")
        .limit(1000);
      if (regionsResult.error) throw new Error(regionsResult.error.message);
      context.regions = (regionsResult.data ?? []).flatMap((raw: Record<string, unknown>) => {
        const price = asNumber(raw["price"]);
        const id = typeof raw["id"] === "string" ? raw["id"] : "";
        const name = typeof raw["name"] === "string" ? raw["name"] : "";
        if (!id || !name || price === null || !Number.isFinite(price) || price < 0) return [];
        return [{ id, name, price, details: extractRegionDetails(raw) }];
      });
    }
  }
  const region = rawRegion ? orderRegion(rawRegion, context.regions) : null;
  if (region && !entities.shipping.governorate) entities.shipping.governorate = region.name;
  const shipping = resolveShippingDecision({
    requestedRegion: rawRegion,
    matchedRegion: region,
    defaultShippingFee: context.defaultShippingFee,
  });

  const matchedProduct =
    context.products.find((product) => product.id === classifierProductId) ??
    (classifierProductHint
      ? (context.products.find(
          (product) =>
            normalize(product.name) === normalize(classifierProductHint ?? "") &&
            normalize(product.name).length >= 3,
        ) ?? null)
      : null);

  if (matchedProduct) entities.order.productNameHint = matchedProduct.name;
  else delete entities.order.productNameHint;

  let variant: CatalogVariant | null = matchedProduct
    ? findVariant(matchedProduct, entities.order.variantHint)
    : null;
  let approvedUnitPrice: number | null = null;
  let pricingPath: PricingPath | null = null;
  let priceOptions: string[] = [];
  let pricingNeedsHuman = false;
  if (matchedProduct) {
    if (entities.order.variantHint && matchedProduct.variants.length > 0 && !variant) {
      pricingPath = "C08";
      priceOptions = matchedProduct.variants.map((item) => item.name);
    } else {
      const pricing = decidePricing(matchedProduct, variant);
      if (pricing.path === "C03" || pricing.path === "C09") {
        pricingPath = pricing.path;
        approvedUnitPrice = pricing.price;
        if (pricing.path === "C09") variant = pricing.variant;
      } else if (pricing.path === "C08") {
        pricingPath = "C08";
        priceOptions = pricing.options;
      } else {
        pricingPath = "K11";
        pricingNeedsHuman = true;
      }
    }
  }

  // بوابة الحفظ الآمن الحتمية (D03/E02/E03): اكتمال الحقول الستة في order_creation فقط.
  const normalizedPhone = normalizeOrderPhone(
    entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "",
  );
  if (normalizedPhone) entities.contact.normalizedPhone = normalizedPhone;
  const addressText = (
    entities.shipping.streetAddress ??
    entities.shipping.rawAddressText ??
    ""
  ).trim();
  const quantityValue = entities.order.quantity ?? 1;
  const needsVariantSelection =
    priceOptions.length > 0 ||
    (matchedProduct !== null &&
      matchedProduct.variants.length > 1 &&
      variant === null &&
      approvedUnitPrice === null);
  const missingOrderFields: string[] = [
    !matchedProduct ? "productName" : "",
    needsVariantSelection ? "variant" : "",
    !region ? "governorate" : "",
    approvedUnitPrice === null ? "unitPrice" : "",
    !entities.contact.recipientName?.trim() ? "recipientName" : "",
    !normalizedPhone ? "phoneNumber" : "",
    addressText.length < 6 ? "shippingAddress" : "",
    !(Number.isInteger(quantityValue) && quantityValue > 0) ? "quantity" : "",
  ].filter(Boolean);
  const orderDataComplete = missingOrderFields.length === 0;
  const canCommitOrder =
    params.mode === "live" &&
    intent === "order_creation" &&
    orderDataComplete &&
    !pricingNeedsHuman;

  const missingFieldsForDraft: string[] = [
    ...(intent === "order_creation" ? missingOrderFields : []),
    ...(!matchedProduct ? ["productName"] : []),
  ].filter((value, index, list) => list.indexOf(value) === index);

  const baseDecision: ActionDecision = {
    actionType:
      intent === "order_tracking"
        ? "track_order_status"
        : intent === "complaints"
          ? "escalate_to_human"
          : intent === "order_creation"
            ? canCommitOrder
              ? "commit_order_request"
              : "collect_order_data"
            : "answer_inquiry",
    requiredNextStep:
      intent === "order_tracking"
        ? "الاستعلام عن حالة الشحنة وتقديم آخر تحديث للعميل"
        : intent === "complaints"
          ? "تسجيل تفاصيل الشكوى وعرض الحل أو التوجيه للممثل البشري"
          : intent === "order_creation"
            ? canCommitOrder
              ? "تنفيذ إنشاء الطلب الآن لاكتمال البيانات الرسمية المطلوبة"
              : `طلب استكمال البيانات المفقودة: ${missingOrderFields.join(" و ")}`
            : "الإجابة عن استفسار العميل وفق بطاقة النية والبطاقات المساعدة والحقائق الرسمية",
    missingDataFields: missingFieldsForDraft,
    isOrderDataComplete: orderDataComplete,
    isExplicitConfirmationReceived: canCommitOrder,
    entitiesSnapshot: entities,
    decisionReason:
      "حارس حتمي: القرار داخل النية تقوده بطاقة النية من R02، والحفظ الآمن فقط عند اكتمال الحقول الستة في order_creation.",
  };
  let decision = baseDecision;
  decisionLabel = decision.actionType;

  const decider = dependencies.decider ?? createAiDecider(scope, `dc:${messageKey}`);
  let decisionOutput: DecisionOutput;
  try {
    decisionOutput = await decider.decide({ instructions: `${assembled.formattedSystemPromptBlock}\n\n${buildDecisionInstructions()}`, prompt: `${DECISION_PROMPT_TEMPLATE}\n\n${JSON.stringify({ intent, planned, missingOrderFields, orderDataComplete, recent: recent.slice(-10), message: params.messageText })}` });
  } catch {
    return { outcome: "human", reply: HUMAN_REPLY, intent, confidence, primaryCard, helperCards, decision: "escalate_to_human", factPack, attachments, issues, totalMs: Date.now() - started, orderCommitted };
  }
  if (decisionOutput.decision === "escalate_to_human") return { outcome: "human", reply: HUMAN_REPLY, intent, confidence, primaryCard, helperCards, decision: "escalate_to_human", factPack, attachments, issues, totalMs: Date.now() - started, orderCommitted };
  const guardedAction = decisionOutput.decision === "commit_order_request" && !canCommitOrder ? "collect_order_data" : decisionOutput.decision;
  decision = { ...baseDecision, actionType: guardedAction, requiredNextStep: decisionOutput.requiredNextStep, missingDataFields: decisionOutput.missingDataFields, decisionReason: decisionOutput.reason };
  decisionLabel = decision.actionType;

  const shippingCardText = planned.requestedData.includes("shipping_policy_card")
    ? (context.cards.find((c) => c.cardId === "card_shipping_policy" && c.isActive)?.instructions ?? "")
    : "";
  const normalizedShippingText = normalizeDigits(shippingCardText);
  const validDefaultShippingFee =
    typeof context.defaultShippingFee === "number" &&
    Number.isFinite(context.defaultShippingFee) &&
    context.defaultShippingFee >= 0
      ? context.defaultShippingFee
      : null;
  const shippingFacts: FactPack = {
    prices: context.regions
      .map((r) => r.price)
      .concat(validDefaultShippingFee !== null ? [validDefaultShippingFee] : [])
      .concat(extractPricesFromText(normalizedShippingText)),
    numbers: Array.from(normalizedShippingText.matchAll(/\d+(?:\.\d+)?/g), (m) => Number(m[0])),
    phones: normalizedShippingText.match(/(?:\+?2)?01[0125]\d{8}/g) ?? [],
    deliveryPromise: null,
    trustedStatements: normalizedShippingText
      .split(/[.!؟?\n]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
  const regionsAsFacts = Object.fromEntries(context.regions.map((item) => [item.name, item.price]));
  const servicesStorePolicies = {
    storePhones: shippingFacts.phones,
    defaultDeliveryPromise: shippingFacts.deliveryPromise,
    shippingFeeByGovernorate: regionsAsFacts,
    defaultShippingFee: validDefaultShippingFee ?? 0,
    returnWindowDays: 0,
    trustedStatements: shippingFacts.trustedStatements ?? [],
  };
  const isOrderCommitAuthorized = canCommitOrder;
  const orders = createOrdersService({
    db: adminDb,
    mode: params.mode,
    system: context.system ?? "",
    product: matchedProduct,
    variant,
    region,
    unitPrice: approvedUnitPrice,
    permitCommit: !dependencies.prepareOnly && isOrderCommitAuthorized,
    ...(!dependencies.prepareOnly && dependencies.orders ? { injected: dependencies.orders } : {}),
  });
  const snapshots = toSnapshots(context.products, matchedProduct, approvedUnitPrice, variant, pricingPath);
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
    matchedProduct && approvedUnitPrice !== null && shipping.fee !== null && quantity
      ? orderAmounts(approvedUnitPrice, quantity, shipping.fee).total
      : undefined;
  factPack = sanitizeFacts(execution.factPack, {
    databaseFacts: shippingFacts,
    approvedUnitPrice,
    ...(typeof shipping.fee === "number" ? { regionPrice: shipping.fee } : {}),
    ...(quantity !== undefined ? { quantity } : {}),
    ...(expectedTotal !== undefined ? { expectedTotal } : {}),
    orderResult: execution.orderResult,
  });

  if (planned.wantsProductImages && planned.requestedData.includes("product_images") && matchedProduct) {
    attachments = imageAttachments(
      pickImages(
        { images: matchedProduct.images ?? [] },
        variant ? { image: variant.image ?? null } : null,
      ),
    );
  }

  if (dependencies.prepareOnly) {
    return { kind: "ready", ...(params.messageId !== undefined ? { messageId: params.messageId } : {}), messageText: params.messageText, ...(params.messageCreatedAt !== undefined ? { messageCreatedAt: params.messageCreatedAt } : {}), mode: params.mode, startedAt: started, intent, confidence, primaryCard, helperCards, decision, factPack, attachments, issues, entities, recentForModel, systemBlock: assembled.formattedSystemPromptBlock, system: context.system, matchedProduct, variant, region, shipping, approvedUnitPrice, pricingPath, priceOptions, pricingNeedsHuman, missingOrderFields, missingFieldsForDraft, needsVariantSelection, orderDataComplete, canCommitOrder, databaseFacts: shippingFacts, products: context.products, regions: context.regions, servicesStorePolicies };
  }

  const orderState = {
    committed: orderCommitted,
    missingFields: missingFieldsForDraft,
    needsVariantSelection,
    variantOptions: priceOptions,
    needsShippingRegion: shipping.fee === null,
    priceMissing: approvedUnitPrice === null,
  };
  const drafter = dependencies.drafter ?? createAiDrafter(scope, `dc:${messageKey}`);
  const draftRequest = buildDraftRequest({
    systemBlock: assembled.formattedSystemPromptBlock,
    decision,
    factPack,
    messageText: params.messageText,
    recent: recentForModel,
    entities,
    matchedProduct,
    pricingPath,
    approvedUnitPrice,
    selectedVariant: variant,
    shipping,
    orderState,
  });
  const rawDraft = (await drafter.draft(draftRequest)).text;
  const parsedReply = parseDraftReply(rawDraft);
  if (!parsedReply) {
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
  let candidate = stripLinks(parsedReply).trim();

  if (decision.actionType === "escalate_to_human") {
    const check = verifyClaims(candidate, factPack);
    issues = check.issues.map((issue) => ({
      kind: issue.kind,
      value: issue.value,
      action: issue.action,
    }));
    return {
      outcome: "human",
      reply: check.ok && candidate ? check.text : HUMAN_REPLY,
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

  if (
    decision.actionType === "commit_order_request" &&
    matchedProduct &&
    region &&
    approvedUnitPrice !== null &&
    orderDataComplete &&
    intent === "order_creation"
  ) {
    const summary = buildOrderSummary({
      product: matchedProduct,
      variant,
      entities,
      region,
      unitPrice: approvedUnitPrice,
    });
    const normalizedDraft = normalize(candidate);
    const quantityForSummary =
      entities.order.quantity && entities.order.quantity > 0 ? entities.order.quantity : 1;
    const amounts = orderAmounts(approvedUnitPrice, quantityForSummary, region.price);
    const requiredValues = [
      matchedProduct.name,
      entities.contact.recipientName ?? "",
      entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "",
      region.name,
      String(quantityForSummary),
      `${money(approvedUnitPrice)} جنيه`,
      `${money(amounts.shipping)} جنيه`,
      `${money(amounts.total)} جنيه`,
    ];
    if (
      !requiredValues
        .filter((value) => value.trim())
        .every((value) => normalizedDraft.includes(normalize(value)))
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


function earlyStage(params: PipelineParams, result: PipelineResult): PreparedDraftStage {
  const emptyEntities = extractUniversalEntities("");
  const decision: ActionDecision = { actionType: result.decision as ActionDecision["actionType"], requiredNextStep: "", missingDataFields: [], isOrderDataComplete: false, isExplicitConfirmationReceived: false, entitiesSnapshot: emptyEntities, decisionReason: "early" };
  return { kind: "early", ...(params.messageId !== undefined ? { messageId: params.messageId } : {}), messageText: params.messageText, ...(params.messageCreatedAt !== undefined ? { messageCreatedAt: params.messageCreatedAt } : {}), mode: params.mode, startedAt: Date.now(), intent: result.intent, confidence: result.confidence, primaryCard: result.primaryCard, helperCards: result.helperCards, decision, factPack: result.factPack, attachments: [], issues: result.issues, entities: emptyEntities, recentForModel: normalizeAssistantMessages(params.recentMessages), systemBlock: "", system: null, matchedProduct: null, variant: null, region: null, shipping: { source: "missing", requestedRegion: null, matchedRegionName: null, fee: null, details: null }, approvedUnitPrice: null, pricingPath: null, priceOptions: [], pricingNeedsHuman: false, missingOrderFields: [], missingFieldsForDraft: [], needsVariantSelection: false, orderDataComplete: false, canCommitOrder: false, databaseFacts: result.factPack, products: [], regions: [], servicesStorePolicies: { storePhones: [], defaultDeliveryPromise: null, shippingFeeByGovernorate: {}, defaultShippingFee: 0, returnWindowDays: 0, trustedStatements: [] }, earlyResult: result };
}

export async function prepareDefinedCardsDraft(adminDb: any, params: PipelineParams, dependencies: PipelineDependencies = {}): Promise<PreparedDraftStage> {
  const result = await legacyDefinedCardsPipeline(adminDb, params, { ...dependencies, prepareOnly: true });
  return "kind" in result ? result : earlyStage(params, result);
}

function mergePreparedStages(stages: PreparedDraftStage[]): PreparedDraftStage {
  if (stages.length === 0) throw new Error("prepared_draft_stages_required");
  if (stages.length === 1) return stages[0]!;
  const ordered = stages.map((stage, index) => ({ stage, index })).sort((a, b) => {
    const at = a.stage.messageCreatedAt ?? "";
    const bt = b.stage.messageCreatedAt ?? "";
    const byTime = at.localeCompare(bt);
    if (byTime) return byTime;
    return a.index - b.index;
  }).map(({ stage }) => stage);
  const latest = ordered[ordered.length - 1]!;
  const allMessages = ordered.map((stage) => stage.messageText.trim()).filter(Boolean);
  const messageText = allMessages.length > 1
    ? allMessages.map((text, index) => `${index + 1}) ${text}`).join("\n")
    : allMessages[0] ?? "";
  const early = ordered.filter((stage) => stage.kind === "early");
  const ready = ordered.filter((stage) => stage.kind === "ready");
  const anyEscalate = early.some((stage) => stage.earlyResult?.decision === "escalate_to_human" || stage.decision.actionType === "escalate_to_human") || ready.some((stage) => stage.decision.actionType === "escalate_to_human");
  if (ready.length === 0) {
    const latestEarly = early[early.length - 1] ?? latest;
    const anyEarlyHuman = early.some((stage) => stage.earlyResult?.outcome === "human");
    const earlyResult = latestEarly.earlyResult
      ? {
          ...latestEarly.earlyResult,
          ...(anyEarlyHuman || anyEscalate ? { outcome: "human" as const } : {}),
          ...(anyEscalate ? { reply: HUMAN_REPLY, decision: "escalate_to_human" } : {}),
          totalMs: Date.now() - latestEarly.startedAt,
        }
      : undefined;
    return { ...latestEarly, messageText, ...(anyEscalate ? { decision: { ...latestEarly.decision, actionType: "escalate_to_human" } } : {}), ...(earlyResult ? { earlyResult } : {}) };
  }
  const readyLatest = ready[ready.length - 1]!;
  const base = { ...readyLatest };
  base.messageText = messageText;
  base.helperCards = [...new Set(ordered.flatMap((stage) => stage.helperCards))];
  base.issues = ordered.flatMap((stage) => stage.issues);
  base.attachments = [...new Map(ordered.flatMap((stage) => stage.attachments).map((attachment) => ["url" in attachment && typeof attachment.url === "string" ? attachment.url : JSON.stringify(attachment), attachment])).values()];
  base.factPack = {
    prices: [...new Set(ordered.flatMap((stage) => stage.factPack.prices))],
    numbers: [...new Set(ordered.flatMap((stage) => stage.factPack.numbers))],
    phones: [...new Set(ordered.flatMap((stage) => stage.factPack.phones))],
    trustedStatements: [...new Set(ordered.flatMap((stage) => stage.factPack.trustedStatements ?? []))],
    deliveryPromise: [...ordered].reverse().find((stage) => stage.factPack.deliveryPromise !== null)?.factPack.deliveryPromise ?? null,
  };
  base.databaseFacts = {
    prices: [...new Set(ordered.flatMap((stage) => stage.databaseFacts.prices))],
    numbers: [...new Set(ordered.flatMap((stage) => stage.databaseFacts.numbers))],
    phones: [...new Set(ordered.flatMap((stage) => stage.databaseFacts.phones))],
    trustedStatements: [...new Set(ordered.flatMap((stage) => stage.databaseFacts.trustedStatements ?? []))],
    deliveryPromise: [...ordered].reverse().find((stage) => stage.databaseFacts.deliveryPromise !== null)?.databaseFacts.deliveryPromise ?? null,
  };
  base.products = [...new Map(ready.flatMap((stage) => stage.products).map((product) => [product.id, product])).values()];
  base.regions = [...new Map(ready.flatMap((stage) => stage.regions).map((region) => [region.id, region])).values()];
  const entities = JSON.parse(JSON.stringify(ready[0]!.entities)) as UniversalExtractedEntities;
  const groups = ["contact", "shipping", "order", "signals"] as const;
  for (const stage of ready.slice(1)) {
    for (const group of groups) {
      const target = entities[group] as unknown as Record<string, unknown>;
      const incoming = stage.entities[group] as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(incoming)) {
        const valid = typeof value === "string" ? value.trim().length > 0 : typeof value === "number" ? Number.isFinite(value) : value === true;
        if (valid) target[key] = value;
      }
    }
    entities.supersededHistory = [...entities.supersededHistory, ...stage.entities.supersededHistory];
    entities.rawUnstructuredFields = { ...(entities.rawUnstructuredFields ?? {}), ...(stage.entities.rawUnstructuredFields ?? {}) };
    if (Number.isFinite(stage.entities.confidenceScore)) entities.confidenceScore = stage.entities.confidenceScore;
  }
  base.entities = entities;
  base.matchedProduct = [...ready].reverse().find((stage) => stage.matchedProduct !== null)?.matchedProduct ?? null;
  base.variant = [...ready].reverse().find((stage) => stage.variant !== null)?.variant ?? null;
  base.region = [...ready].reverse().find((stage) => stage.region !== null)?.region ?? null;
  const lastResolvedShipping =
    [...ready].reverse().find((stage) => stage.shipping.fee !== null)?.shipping ??
    readyLatest.shipping;
  base.shipping = lastResolvedShipping;
  if (base.region && base.shipping.source !== "region") {
    base.shipping = resolveShippingDecision({
      requestedRegion: base.shipping.requestedRegion ?? base.region.name,
      matchedRegion: base.region,
      defaultShippingFee: base.shipping.fee,
    });
  }
  base.approvedUnitPrice = [...ready].reverse().find((stage) => stage.approvedUnitPrice !== null)?.approvedUnitPrice ?? null;
  if (base.matchedProduct) entities.order.productNameHint = base.matchedProduct.name;
  if (base.region) entities.shipping.governorate = base.region.name;
  const lastProductStage = base.matchedProduct
    ? [...ready].reverse().find((stage) => stage.matchedProduct?.id === base.matchedProduct?.id)
    : undefined;
  base.pricingNeedsHuman = lastProductStage?.pricingNeedsHuman ?? false;
  base.pricingPath =
    base.variant && base.approvedUnitPrice !== null
      ? "C09"
      : base.matchedProduct
        ? [...ready]
            .reverse()
            .find(
              (stage) =>
                stage.matchedProduct?.id === base.matchedProduct?.id &&
                stage.pricingPath !== null,
            )?.pricingPath ?? null
        : null;
  base.priceOptions = readyLatest.priceOptions.length
    ? readyLatest.priceOptions
    : base.variant
      ? []
      : [...ready].reverse().find((stage) => stage.priceOptions.length > 0)?.priceOptions ?? [];
  const normalizedPhone = normalizeOrderPhone(entities.contact.normalizedPhone ?? entities.contact.phoneNumber ?? "");
  if (normalizedPhone) entities.contact.normalizedPhone = normalizedPhone;
  const addressText = (entities.shipping.streetAddress ?? entities.shipping.rawAddressText ?? "").trim();
  base.needsVariantSelection = base.priceOptions.length > 0 || (base.matchedProduct !== null && base.matchedProduct.variants.length > 1 && base.variant === null && base.approvedUnitPrice === null);
  base.missingOrderFields = [
    !base.matchedProduct ? "productName" : "",
    base.needsVariantSelection ? "variant" : "",
    !base.region ? "governorate" : "",
    base.approvedUnitPrice === null ? "unitPrice" : "",
    !entities.contact.recipientName?.trim() ? "recipientName" : "",
    !normalizedPhone ? "phoneNumber" : "",
    addressText.length < 6 ? "shippingAddress" : "",
    !(Number.isInteger(entities.order.quantity ?? 1) && (entities.order.quantity ?? 1) > 0) ? "quantity" : "",
  ].filter(Boolean);
  base.orderDataComplete = base.missingOrderFields.length === 0;
  base.canCommitOrder = base.mode === "live" && base.intent === "order_creation" && base.orderDataComplete && !base.pricingNeedsHuman;
  base.missingFieldsForDraft = [
    ...(base.intent === "order_creation" ? base.missingOrderFields : []),
    ...(!base.matchedProduct ? ["productName"] : []),
  ].filter((value, index, list) => list.indexOf(value) === index);
  const anyCommit = ready.some((stage) => stage.decision.actionType === "commit_order_request");
  const actionType = anyEscalate
    ? "escalate_to_human"
    : anyCommit && base.canCommitOrder
      ? "commit_order_request"
      : base.decision.actionType === "commit_order_request" && !base.canCommitOrder
        ? "collect_order_data"
        : base.decision.actionType;
  base.decision = {
    ...base.decision,
    actionType,
    missingDataFields: base.missingFieldsForDraft,
    isOrderDataComplete: base.orderDataComplete,
    isExplicitConfirmationReceived: base.canCommitOrder,
    entitiesSnapshot: entities,
  };
  if (new Set(ready.map((stage) => stage.primaryCard)).size > 1)
    base.systemBlock = [...new Set(ready.map((stage) => stage.systemBlock).filter(Boolean))].join("\n\n---\n\n");
  return base;
}

export async function finalizeDefinedCardsDraft(adminDb: any, stages: PreparedDraftStage[], params: Pick<PipelineParams, "workspaceId" | "conversationId" | "mode" | "customerId" | "messageId">, dependencies: PipelineDependencies = {}): Promise<PipelineResult> {
  const started = Date.now();
  const merged = mergePreparedStages(stages);
  if (merged.kind === "early" && merged.earlyResult) return { ...merged.earlyResult, totalMs: Date.now() - started };
  let execution = { executionStatus: "skipped" as "success" | "failed" | "skipped", orderResult: null as OrderResult | null, factPack: merged.factPack };
  let orderCommitted = false;
  if (merged.decision.actionType === "commit_order_request" && merged.canCommitOrder && params.mode === "live") {
    const orders = createOrdersService({ db: adminDb, mode: params.mode, system: merged.system ?? "", product: merged.matchedProduct, variant: merged.variant, region: merged.region, unitPrice: merged.approvedUnitPrice, permitCommit: true, ...(dependencies.orders ? { injected: dependencies.orders } : {}) });
    const snapshots = toSnapshots(merged.products, merged.matchedProduct, merged.approvedUnitPrice, merged.variant, merged.pricingPath);
    execution = await (await import("@/core/defined-cards/execution-engine")).executeStageFive({ decision: merged.decision, workspaceId: params.workspaceId, conversationId: params.conversationId, ...(params.customerId ? { customerId: params.customerId } : {}), intendedProductHint: merged.matchedProduct?.name ?? null }, { orders, storePolicies: merged.servicesStorePolicies, catalogProducts: snapshots });
    orderCommitted = execution.orderResult !== null;
  }
  const quantity = merged.entities.order.quantity && merged.entities.order.quantity > 0 ? merged.entities.order.quantity : undefined;
  const expectedTotal = merged.matchedProduct && merged.approvedUnitPrice !== null && merged.shipping.fee !== null && quantity ? orderAmounts(merged.approvedUnitPrice, quantity, merged.shipping.fee).total : undefined;
  const factPack = sanitizeFacts(execution.factPack, { databaseFacts: merged.databaseFacts, approvedUnitPrice: merged.approvedUnitPrice, ...(typeof merged.shipping.fee === "number" ? { regionPrice: merged.shipping.fee } : {}), ...(quantity !== undefined ? { quantity } : {}), ...(expectedTotal !== undefined ? { expectedTotal } : {}), orderResult: execution.orderResult });
  const orderState = { committed: orderCommitted, missingFields: merged.missingFieldsForDraft, needsVariantSelection: merged.needsVariantSelection, variantOptions: merged.priceOptions, needsShippingRegion: merged.shipping.fee === null, priceMissing: merged.approvedUnitPrice === null };
  const drafter = dependencies.drafter ?? createAiDrafter({ workspace_id: params.workspaceId, system: merged.system as BillScope["system"] }, `dc:${params.messageId ?? params.conversationId}`);
  const raw = (await drafter.draft(buildDraftRequest({ systemBlock: merged.systemBlock, decision: merged.decision, factPack, messageText: merged.messageText, recent: merged.recentForModel, entities: merged.entities, matchedProduct: merged.matchedProduct, pricingPath: merged.pricingPath, approvedUnitPrice: merged.approvedUnitPrice, selectedVariant: merged.variant, shipping: merged.shipping, orderState }))).text;
  const parsed = parseDraftReply(raw);
  if (!parsed) return { outcome: "fallback", reply: FALLBACK, intent: merged.intent, confidence: merged.confidence, primaryCard: merged.primaryCard, helperCards: merged.helperCards, decision: merged.decision.actionType, factPack, attachments: [], issues: merged.issues, totalMs: Date.now() - started, orderCommitted };
  let candidate = stripLinks(parsed).trim();
  if (merged.decision.actionType === "commit_order_request" && merged.matchedProduct && merged.region && merged.approvedUnitPrice !== null && merged.orderDataComplete) candidate = buildOrderSummary({ product: merged.matchedProduct, variant: merged.variant, entities: merged.entities, region: merged.region, unitPrice: merged.approvedUnitPrice });
  const check = verifyClaims(candidate, factPack);
  const issues = check.issues.map((issue) => ({ kind: issue.kind, value: issue.value, action: issue.action }));
  if (merged.decision.actionType === "escalate_to_human") {
    return {
      outcome: "human",
      reply: check.ok && candidate ? check.text : HUMAN_REPLY,
      intent: merged.intent,
      confidence: merged.confidence,
      primaryCard: merged.primaryCard,
      helperCards: merged.helperCards,
      decision: merged.decision.actionType,
      factPack,
      attachments: [],
      issues,
      totalMs: Date.now() - started,
      orderCommitted,
    };
  }
  const repaired = check.ok ? check : verifyClaims(check.text, factPack);
  const valid = repaired.ok && repaired.text.trim();
  const orderFailed = merged.decision.actionType === "commit_order_request" && (!orderCommitted || execution.executionStatus === "failed");
  const outcome = orderFailed ? "human" : merged.decision.actionType === "clarify_details" ? "clarify" : valid ? "reply" : "fallback";
  return {
    outcome,
    reply: orderFailed ? HUMAN_REPLY : valid ? repaired.text : FALLBACK,
    intent: merged.intent,
    confidence: merged.confidence,
    primaryCard: merged.primaryCard,
    helperCards: merged.helperCards,
    decision: merged.decision.actionType,
    factPack,
    attachments: outcome === "reply" ? merged.attachments : [],
    issues,
    totalMs: Date.now() - started,
    orderCommitted,
  };
}

export async function runDefinedCardsPipeline(adminDb: any, params: PipelineParams, dependencies: PipelineDependencies = {}): Promise<PipelineResult> {
  const stage = await prepareDefinedCardsDraft(adminDb, params, dependencies);
  return finalizeDefinedCardsDraft(adminDb, [stage], params, dependencies);
}

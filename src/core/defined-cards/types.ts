export const DEFINED_CARD_IDS = [
  "card_greeting",
  "card_product_inquiry",
  "card_purchase_intent",
  "card_order_creation",
  "card_order_tracking",
  "card_complaints",
  "card_shipping_policy",
  "card_warranty_policy",
  "card_general_topics",
  "card_customer_reception",
  "card_response_voice",
  "card_offers_discounts",
] as const;

export type CardId = (typeof DEFINED_CARD_IDS)[number];

export const INTENT_IDS = [
  "greeting",
  "product_inquiry",
  "purchase_intent",
  "order_creation",
  "order_tracking",
  "complaints",
  "shipping_policy",
  "warranty_policy",
  "general_topics",
] as const;

export type IntentId = (typeof INTENT_IDS)[number];
export type CardRole = "primary" | "helper" | "phase" | "flexible";
export type CardCategory = "intent" | "phase" | "flexible";

export interface CardDefinition {
  id: CardId;
  nameAr: string;
  category: CardCategory;
  defaultPrimaryForIntent?: IntentId;
  description: string;
  allowedAsHelper: boolean;
  prohibitions: string[];
}

export interface StoreCardContent {
  cardId: CardId;
  workspaceId: string;
  title: string;
  instructions: string;
  examples?: string[];
  isActive: boolean;
  updatedAt: string;
}

export type CardEffectiveStatus = "active" | "empty" | "inactive" | "missing";

export interface AssembledCardEntry {
  cardId: CardId;
  nameAr: string;
  category: CardCategory;
  role: CardRole;
  description: string;
  prohibitions: string[];
  status: CardEffectiveStatus;
  instructions: string | null;
  examples: string[];
}

export interface AssembleCardsInput {
  workspaceId: string;
  primaryCardId: CardId;
  helperCardIds?: CardId[];
  phaseCards?: {
    receptionCardId?: CardId;
    responseVoiceCardId?: CardId;
  };
  storeContents: Partial<Record<CardId, StoreCardContent | null>>;
}

export interface AssembledCardsOutput {
  primaryCard: AssembledCardEntry;
  helperCards: AssembledCardEntry[];
  phaseCards: {
    reception?: AssembledCardEntry;
    responseVoice?: AssembledCardEntry;
  };
  activeDirectives: string[];
  formattedSystemPromptBlock: string;
}

// ==========================================
// عقود المرحلة 1: الاستقبال وفهم الرسالة (Reception)
// ==========================================

export type IntendedProductResolution = "resolved" | "ambiguous" | "unspecified";

export interface IntendedProductReference {
  resolution: IntendedProductResolution;
  rawMention: string | null;
  normalizedHint: string | null;
  ambiguousCandidates?: string[];
}

export interface ClassificationEvidence {
  matchedSignals: string[];
  conversationalAnchor?: string;
  sentiment: "positive" | "neutral" | "frustrated" | "urgent";
}

export interface ResolvedIntentOutput {
  status: "resolved";
  primaryIntent: IntentId;
  routeId: `route_${IntentId}`;
  intendedProduct: IntendedProductReference;
  customerGoal: string;
  confidence: number;
  evidence: ClassificationEvidence;
  matchedProductId?: string | null;
  productConfidence?: number;
  routingDecision?: RoutingDecision;
  inquiryType?: InquiryType | null;
  helperCardIds?: CardId[];
  wantsProductImages?: boolean;
  extractedFields?: ClassifierExtractedFields;
}

export interface ClarificationNeededOutput {
  status: "clarification_needed";
  clarificationReason: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
  candidateIntents?: IntentId[];
  intendedProduct: IntendedProductReference;
  clarificationPromptGoal: string;
  confidence: number;
  evidence: ClassificationEvidence;
  matchedProductId?: string | null;
  productConfidence?: number;
  routingDecision?: RoutingDecision;
  inquiryType?: InquiryType | null;
  helperCardIds?: CardId[];
  wantsProductImages?: boolean;
  extractedFields?: ClassifierExtractedFields;
}

export type ReceptionOutput = ResolvedIntentOutput | ClarificationNeededOutput;

export const MIN_ROUTING_CONFIDENCE = 0.8;

export type RoutingDecision = "route_to_intent" | "route_to_inquiry";
export type InquiryType = "clarify_product" | "clarify_intent" | "clarify_both";

export interface ClassifierProductCandidate {
  id: string;
  name: string;
}

export interface ClassifierIntentResult {
  id: IntentId | "clarification_needed";
  confidence: number;
}

export interface ClassifierProductResult {
  id: string | null;
  name?: string | null;
  confidence: number;
}

export interface ClassifierRoutingOutput {
  routingDecision: RoutingDecision;
  inquiryType: InquiryType | null;
}

export interface ClassifierExtractedFields {
  recipientName?: string | null | undefined;
  phoneNumber?: string | null | undefined;
  shippingAddress?: string | null | undefined;
  governorate?: string | null | undefined;
  quantity?: number | null | undefined;
  variantHint?: string | null | undefined;
  complaintDetails?: string | null | undefined;
  orderTrackingNumber?: string | null | undefined;
}

export interface ClassifierRawOutput {
  primaryIntent: IntentId | "clarification_needed";
  confidence: number;
  productId: string | null;
  productConfidence: number;
  routingDecision: RoutingDecision;
  inquiryType: InquiryType | null;
  customerGoal: string;
  sentiment: "positive" | "neutral" | "frustrated" | "urgent";
  intendedProductHint: string | null;
  matchedSignals: string[];
  clarificationReason?: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
  helperCardIds?: CardId[];
  wantsProductImages?: boolean;
  extractedFields?: ClassifierExtractedFields;
}

export interface IIntentClassifierModel {
  classify(context: {
    text: string;
    normalizedText: string;
    conversationalAnchor?: string;
    recentMessages: Array<{ role: string; text: string }>;
    receptionCardInstructions?: string;
    catalogProducts?: ClassifierProductCandidate[];
  }): Promise<ClassifierRawOutput>;
}

// ==========================================
// عقود المرحلة 2: التخطيط وتحديد المطلوب (Planning)
// ==========================================

export const MAX_HELPER_CARDS = 3;

export interface ExtractionFieldRequest {
  field: string;
  purpose: string;
  isMandatoryForRoute: boolean;
}

export interface ContextualHelperAttachment {
  cardId: CardId;
  contextualReason: string;
  role: "helper";
  priority: number;
}

export interface ExecutionPlan {
  primaryCardId: CardId;
  primaryIntent: IntentId;
  requestedExtractionFields: ExtractionFieldRequest[];
  contextualHelperCards: ContextualHelperAttachment[];
  activeCardIds: CardId[];
  planningNotes: string;
}

// ==========================================
// عقود المرحلة 3: الاستخراج والتحليل السياقي (Extraction & Contextual Analysis)
// ==========================================

export interface CustomerContactEntities {
  recipientName?: string;
  phoneNumber?: string;
  alternativePhone?: string;
  normalizedPhone?: string;
}

export interface ShippingLocationEntities {
  governorate?: string;
  city?: string;
  streetAddress?: string;
  landmark?: string;
  rawAddressText?: string;
}

export interface OrderInterestEntities {
  productNameHint?: string;
  variantHint?: string;
  quantity?: number;
  extractedPriceHint?: number;
}

export interface ContextualSignalEntities {
  orderTrackingNumber?: string;
  complaintDetails?: string;
  discountInquiry?: boolean;
  shippingCostInquiry?: boolean;
  warrantyInquiry?: boolean;
}

export interface SupersededEntityRecord {
  field: string;
  previousValue: string;
  newValue: string;
  supersededAt: string;
  reason: "customer_correction";
}

export interface UniversalExtractedEntities {
  contact: CustomerContactEntities;
  shipping: ShippingLocationEntities;
  order: OrderInterestEntities;
  signals: ContextualSignalEntities;
  supersededHistory: SupersededEntityRecord[];
  rawUnstructuredFields?: Record<string, unknown>;
  confidenceScore: number;
}

export interface ContextualInsight {
  topic: string;
  sourceCardId: CardId;
  summary: string;
}

export interface StageThreeAnalysis {
  entities: UniversalExtractedEntities;
  confirmedEntities: Partial<Pick<UniversalExtractedEntities, "contact" | "shipping" | "order" | "signals">>;
  contextualInsights: ContextualInsight[];
}

// ==========================================
// عقود المرحلة 4: اتخاذ القرار (Decision)
// ==========================================

export type DecisionActionType =
  | "answer_inquiry"
  | "clarify_details"
  | "collect_order_data"
  | "summarize_order_for_confirmation"
  | "commit_order_request"
  | "track_order_status"
  | "escalate_to_human";

export interface ActionDecision {
  actionType: DecisionActionType;
  requiredNextStep: string;
  missingDataFields: string[];
  isOrderDataComplete: boolean;
  isExplicitConfirmationReceived: boolean;
  entitiesSnapshot: UniversalExtractedEntities;
  decisionReason: string;
  contextualNotes?: string[];
}

// ==========================================
// عقود المرحلة 7: التحقق الصارم من الرد (Verification)
// ==========================================

export interface UnsupportedClaim {
  kind: string;
  claimText: string;
  reason: string;
}

export interface VerificationIssue {
  kind: string;
  value: string;
  action: "blocked";
}

export interface VerificationOutput {
  passed: boolean;
  verifiedText: string;
  blockedReason: string | null;
  unsupportedClaims: UnsupportedClaim[];
  issuesFound: VerificationIssue[];
  isClean: boolean;
}

// ==========================================
// عقد مخرج الصائغ R02 (قرار داخل النية + صياغة الرد)
// ==========================================

export type DraftDecisionType =
  | "answer_inquiry"
  | "collect_order_data"
  | "commit_order_request"
  | "clarify_details"
  | "escalate_to_human";

export interface StructuredDraftOutput {
  decision: DraftDecisionType;
  reply: string;
  escalationReason?: string | null;
}

// ==========================================
// عقود المرحلة 5 (التنفيذ وبناء حزم الحقائق - Execution & FactPack)
// ==========================================

import type { FactPack, OrderResult, ExecutionOutput } from "./stages";
import type { IPricingEngine, IOrderExecutionService } from "./interfaces";

export interface StorePolicyFacts {
  storePhones: string[];
  defaultDeliveryPromise: string | null;
  shippingFeeByGovernorate: Record<string, number>;
  defaultShippingFee: number;
  returnWindowDays: number;
  trustedStatements: string[];
}

export interface CatalogProductSnapshot {
  productId: string;
  productName: string;
  basePrice: number | null;
  variants: Array<{ id: string; name: string; price: number | null }>;
}

export type FactPackEntities = FactPack;

export interface ExecutionServices {
  pricing?: IPricingEngine;
  orders?: IOrderExecutionService;
  storePolicies?: Partial<StorePolicyFacts>;
  catalogProducts?: CatalogProductSnapshot[];
}

export interface ExecutionEngineInput {
  decision: ActionDecision;
  workspaceId: string;
  conversationId: string;
  customerId?: string;
  intendedProductHint?: string | null;
}

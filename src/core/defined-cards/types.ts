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

/** حالات محتوى المتجر لكل بطاقة في مجمّع البطاقات */
export type CardEffectiveStatus = "active" | "empty" | "inactive" | "missing";

/** واجهة البطاقة بعد المعالجة والتجميع */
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

/** مدخلات وحدة تجميع البطاقات */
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

/** مخرجات وحدة تجميع البطاقات المجهزة للذكاء الاصطناعي */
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
// عقود المرحلة الرابعة (Intent Classification & Routing)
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

/** النية المحسومة بنجاح */
export interface ResolvedIntentOutput {
  status: "resolved";
  primaryIntent: IntentId;
  routeId: `route_${IntentId}`;
  intendedProduct: IntendedProductReference;
  customerGoal: string;
  confidence: number;
  evidence: ClassificationEvidence;
}

/** حالة الغموض المستوجبة للاستيضاح — خالية من أي مسار أو بطاقة نية */
export interface ClarificationNeededOutput {
  status: "clarification_needed";
  clarificationReason: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
  candidateIntents?: IntentId[];
  intendedProduct: IntendedProductReference;
  clarificationPromptGoal: string;
  confidence: number;
  evidence: ClassificationEvidence;
}

/** العقد المرجعي الموحد لمخرجات المصنف ومرحلة الاستقبال */
export type ReceptionOutput = ResolvedIntentOutput | ClarificationNeededOutput;

/** واجهة نموذج مصنف النوايا التجريدي القابل للمحاكاة */
export interface IIntentClassifierModel {
  classify(context: {
    text: string;
    normalizedText: string;
    conversationalAnchor?: string;
    recentMessages: Array<{ role: string; text: string }>;
  }): Promise<{
    primaryIntent: IntentId | "clarification_needed";
    confidence: number;
    customerGoal: string;
    sentiment: "positive" | "neutral" | "frustrated" | "urgent";
    intendedProductHint: string | null;
    matchedSignals: string[];
    clarificationReason?: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context";
  }>;
}

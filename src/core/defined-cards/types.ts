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

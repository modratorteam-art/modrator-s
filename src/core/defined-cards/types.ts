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

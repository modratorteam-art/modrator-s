import { DEFINED_CARD_IDS, type CardId, type IntentId } from "./types";
import { isCardAllowedAsHelper } from "./registry";

export const INTENT_TO_PRIMARY_CARD: Record<IntentId, CardId> = {
  greeting: "card_greeting",
  product_inquiry: "card_product_inquiry",
  purchase_intent: "card_purchase_intent",
  order_creation: "card_order_creation",
  order_tracking: "card_order_tracking",
  complaints: "card_complaints",
  shipping_policy: "card_shipping_policy",
  warranty_policy: "card_warranty_policy",
  general_topics: "card_general_topics",
};

export function getPrimaryCardForIntent(intent: IntentId): CardId {
  return INTENT_TO_PRIMARY_CARD[intent];
}

export function resolveHelperCards(params: {
  intent: IntentId;
  requestedHelpers?: CardId[];
  contextKeywords?: string[];
}): CardId[] {
  void params.contextKeywords;
  const primary = getPrimaryCardForIntent(params.intent);
  const result: CardId[] = [];
  for (const requested of params.requestedHelpers ?? []) {
    if (!(DEFINED_CARD_IDS as readonly string[]).includes(requested)) {
      throw new Error(`Unknown helper card: ${requested}`);
    }
    if (requested !== primary && isCardAllowedAsHelper(requested) && !result.includes(requested)) {
      result.push(requested);
    }
    if (result.length === 3) break;
  }
  return result;
}

export interface ResolvedConflict {
  resolvedDirective: string;
  conflictDetected: boolean;
  resolutionReason: string;
}

const HARD_FACT_TERMS = ["verifyClaims", "catalog price", "shipping cost", "inventory", "database facts", "سعر الكتالوج", "تكلفة الشحن", "المخزون", "حقائق قاعدة البيانات"];

export function resolveInstructionConflict(params: {
  primaryCard: CardId;
  helperCards: CardId[];
  primaryDirective: string;
  helperDirectives: string[];
}): ResolvedConflict {
  const helperRelevant = params.helperCards.length > 0 && params.helperDirectives.some((directive) => directive.trim() !== "");
  const conflictDetected = helperRelevant && params.helperDirectives.some((directive) => directive.trim() !== params.primaryDirective.trim());
  const hardFact = HARD_FACT_TERMS.some((term) => params.primaryDirective.includes(term) || params.helperDirectives.some((directive) => directive.includes(term)));
  return {
    resolvedDirective: params.primaryDirective,
    conflictDetected,
    resolutionReason: hardFact
      ? `تُحترم الحقائق الصلبة وحصانة التحقق، مع أولوية ${params.primaryCard} في القرار النهائي.`
      : `تسود البطاقة الرئيسية ${params.primaryCard}؛ التعليمات الخاصة تتقدم على العامة.`,
  };
}

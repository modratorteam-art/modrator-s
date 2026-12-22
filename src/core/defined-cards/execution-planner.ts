import { INTENT_TO_PRIMARY_CARD } from "./intents";
import { isCardAllowedAsHelper } from "./registry";
import {
  MAX_HELPER_CARDS,
  type CardId,
  type ExecutionPlan,
  type HelperCardAttachment,
  type ResolvedIntentOutput,
} from "./types";

export interface PlanExecutionOptions {
  text: string;
  candidateHelpers?: Array<{ cardId: CardId; reason: string }>;
  availableCards?: CardId[];
}

function detectHelperCandidates(text: string, primaryCard: CardId): Array<{ cardId: CardId; reason: string }> {
  const candidates: Array<{ cardId: CardId; reason: string }> = [];
  const lower = text.toLowerCase();
  if (primaryCard !== "card_shipping_policy" && ["شحن", "توصيل", "مصاريف الشحن", "بيوصل في كام يوم", "محافظة"].some((word) => lower.includes(word))) {
    candidates.push({ cardId: "card_shipping_policy", reason: "استفسار عن الشحن أو التوصيل" });
  }
  if (primaryCard !== "card_offers_discounts" && ["خصم", "عرض", "اوفر", "أوفر", "تخفيض", "كود"].some((word) => lower.includes(word))) {
    candidates.push({ cardId: "card_offers_discounts", reason: "اهتمام بالعروض والخصومات" });
  }
  if (primaryCard !== "card_warranty_policy" && ["ضمان", "استرجاع", "استبدال", "ارجع", "معاينة"].some((word) => lower.includes(word))) {
    candidates.push({ cardId: "card_warranty_policy", reason: "استفسار عن الضمان أو الاستبدال" });
  }
  if (primaryCard !== "card_product_inquiry" && ["مواصفات", "مقاس", "الوان", "ألوان", "صناعة ايه", "طريقة استخدام"].some((word) => lower.includes(word))) {
    candidates.push({ cardId: "card_product_inquiry", reason: "طلب تفاصيل أو مواصفات المنتج" });
  }
  if (primaryCard !== "card_complaints" && ["مشكلة", "مشتكي", "خربان", "بايظ", "عيب"].some((word) => lower.includes(word))) {
    candidates.push({ cardId: "card_complaints", reason: "ورود مشكلة أو شكوى" });
  }
  return candidates;
}

export function planExecution(reception: ResolvedIntentOutput, options: PlanExecutionOptions): ExecutionPlan {
  const primaryCardId = INTENT_TO_PRIMARY_CARD[reception.primaryIntent];
  const detectedCandidates = options.candidateHelpers ?? detectHelperCandidates(options.text, primaryCardId);
  const availableSet = options.availableCards ? new Set(options.availableCards) : null;
  const helperCards: HelperCardAttachment[] = [];
  const seenHelperIds = new Set<CardId>([primaryCardId]);

  for (const candidate of detectedCandidates) {
    if (helperCards.length >= MAX_HELPER_CARDS) break;
    if (seenHelperIds.has(candidate.cardId)) continue;
    if (availableSet && !availableSet.has(candidate.cardId)) continue;
    if (!isCardAllowedAsHelper(candidate.cardId)) continue;
    seenHelperIds.add(candidate.cardId);
    helperCards.push({ cardId: candidate.cardId, inclusionReason: candidate.reason, role: "helper", priority: helperCards.length + 1 });
  }

  const activeCardIds: CardId[] = [primaryCardId, ...helperCards.map((helper) => helper.cardId)];
  const planningNotes = helperCards.length > 0
    ? `تم إسناد البطاقة الرئيسية ${primaryCardId} مع ${helperCards.length} بطاقة مساعدة.`
    : `تم إسناد البطاقة الرئيسية ${primaryCardId} دون بطاقات مساعدة.`;
  return { primaryCardId, primaryIntent: reception.primaryIntent, helperCards, activeCardIds, planningNotes };
}

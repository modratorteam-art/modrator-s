import { INTENT_TO_PRIMARY_CARD } from "./intents";
import { isCardAllowedAsHelper } from "./registry";
import {
  MAX_HELPER_CARDS,
  type CardId,
  type ContextualHelperAttachment,
  type ExecutionPlan,
  type ExtractionFieldRequest,
  type IntentId,
  type ResolvedIntentOutput,
} from "./types";

export interface PlanExecutionOptions {
  text: string;
  candidateHelpers?: Array<{ cardId: CardId; reason: string }>;
  availableCards?: CardId[];
}

function determineExtractionRequests(intent: IntentId, text: string): ExtractionFieldRequest[] {
  const requests: ExtractionFieldRequest[] = [
    { field: "phoneNumber", purpose: "التعرف على هوية الاتصال بالعميل", isMandatoryForRoute: intent === "order_creation" },
    { field: "recipientName", purpose: "اسم العميل المسجل للتوصيل أو المخاطبة", isMandatoryForRoute: intent === "order_creation" },
    { field: "shippingAddress", purpose: "عنوان التوصيل والمحافظة للتكلفة والشحن", isMandatoryForRoute: intent === "order_creation" },
  ];

  if (intent === "order_tracking" || text.includes("شحن") || text.includes("طلب")) {
    requests.push({ field: "orderTrackingNumber", purpose: "رقم الطلب أو كود التتبع للاستعلام", isMandatoryForRoute: intent === "order_tracking" });
  }

  if (intent === "complaints") {
    requests.push({ field: "complaintDetails", purpose: "وصف تفاصيل الشكوى والضرر الواقع", isMandatoryForRoute: true });
  }

  if (intent === "order_creation" || intent === "purchase_intent") {
    requests.push({ field: "quantity", purpose: "عدد القطع المطلوبة للشراء", isMandatoryForRoute: false });
  }

  return requests;
}

function detectHelperCandidates(text: string, primaryCard: CardId): Array<{ cardId: CardId; reason: string }> {
  const candidates: Array<{ cardId: CardId; reason: string }> = [];
  const lower = text.toLowerCase();

  if (
    primaryCard !== "card_shipping_policy" &&
    ["شحن", "توصيل", "مصاريف الشحن", "بيوصل في كام يوم", "محافظة", "محافظه", "مناطق التوصيل"].some((w) => lower.includes(w))
  ) {
    candidates.push({ cardId: "card_shipping_policy", reason: "استفسار العميل عن تكلفة أو مناطق أو مواعيد الشحن" });
  }

  if (
    primaryCard !== "card_offers_discounts" &&
    ["خصم", "عرض", "اوفر", "أوفر", "تخفيض", "كود", "تخفيضات"].some((w) => lower.includes(w))
  ) {
    candidates.push({ cardId: "card_offers_discounts", reason: "اهتمام العميل بالعروض والخصومات المتاحة" });
  }

  if (
    primaryCard !== "card_warranty_policy" &&
    ["ضمان", "استرجاع", "استبدال", "ارجع", "معاينة", "معاينه", "كسر"].some((w) => lower.includes(w))
  ) {
    candidates.push({ cardId: "card_warranty_policy", reason: "طلب توضيح شروط الضمان والاستبدال والمعاينة" });
  }

  if (
    primaryCard !== "card_product_inquiry" &&
    ["مواصفات", "مقاس", "الوان", "ألوان", "صناعة ايه", "طريقة استخدام", "خامات"].some((w) => lower.includes(w))
  ) {
    candidates.push({ cardId: "card_product_inquiry", reason: "الحاجة إلى توضيح مواصفات أو تفاصيل المنتج" });
  }

  if (
    primaryCard !== "card_complaints" &&
    ["مشكلة", "مشكله", "مشتكي", "خربان", "بايظ", "عيب", "متأخر"].some((w) => lower.includes(w))
  ) {
    candidates.push({ cardId: "card_complaints", reason: "ورود مؤشر على مشكلة أو اعتراض من العميل" });
  }

  return candidates;
}

/**
 * المرحلة 2: التخطيط وتحديد المطلوب حصرياً.
 * تحدد حقول الاستخراج والبطاقات التوجيهية المساعدة ولا تنفذ أي استخراج أو عمليات برمجية.
 */
export function planExecution(reception: ResolvedIntentOutput, options: PlanExecutionOptions): ExecutionPlan {
  const primaryCardId = INTENT_TO_PRIMARY_CARD[reception.primaryIntent];
  const requestedExtractionFields = determineExtractionRequests(reception.primaryIntent, options.text);
  const detectedCandidates = options.candidateHelpers ?? detectHelperCandidates(options.text, primaryCardId);
  const availableSet = options.availableCards ? new Set(options.availableCards) : null;
  const contextualHelperCards: ContextualHelperAttachment[] = [];
  const seenHelperIds = new Set<CardId>([primaryCardId]);

  for (const candidate of detectedCandidates) {
    if (contextualHelperCards.length >= MAX_HELPER_CARDS) break;
    if (seenHelperIds.has(candidate.cardId)) continue;
    if (availableSet && !availableSet.has(candidate.cardId)) continue;
    if (!isCardAllowedAsHelper(candidate.cardId)) continue;
    seenHelperIds.add(candidate.cardId);
    contextualHelperCards.push({
      cardId: candidate.cardId,
      contextualReason: candidate.reason,
      role: "helper",
      priority: contextualHelperCards.length + 1,
    });
  }

  const activeCardIds: CardId[] = [primaryCardId, ...contextualHelperCards.map((helper) => helper.cardId)];
  const planningNotes =
    contextualHelperCards.length > 0
      ? `تم ربط البطاقة الرئيسية ${primaryCardId} وإرفاق ${contextualHelperCards.length} بطاقة توجيهية مساعدة مع ${requestedExtractionFields.length} طلب استخراج بيانات.`
      : `تم ربط البطاقة الرئيسية ${primaryCardId} دون بطاقات مساعدة، مع ${requestedExtractionFields.length} طلب استخراج بيانات.`;

  return {
    primaryCardId,
    primaryIntent: reception.primaryIntent,
    requestedExtractionFields,
    contextualHelperCards,
    activeCardIds,
    planningNotes,
  };
}

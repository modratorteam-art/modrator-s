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
  text?: string;
  candidateHelpers?: Array<{ cardId: CardId; reason: string }> | CardId[];
  availableCards?: CardId[];
}

function determineExtractionRequests(intent: IntentId): ExtractionFieldRequest[] {
  return [
    { field: "phoneNumber", purpose: "التعرف على هوية الاتصال بالعميل", isMandatoryForRoute: intent === "order_creation" },
    { field: "recipientName", purpose: "اسم العميل المسجل للتوصيل أو المخاطبة", isMandatoryForRoute: intent === "order_creation" },
    { field: "shippingAddress", purpose: "عنوان التوصيل والمحافظة للتكلفة والشحن", isMandatoryForRoute: intent === "order_creation" },
    ...(intent === "order_tracking"
      ? [{ field: "orderTrackingNumber", purpose: "رقم الطلب أو كود التتبع للاستعلام", isMandatoryForRoute: true }]
      : []),
    ...(intent === "complaints"
      ? [{ field: "complaintDetails", purpose: "وصف تفاصيل الشكوى والضرر الواقع", isMandatoryForRoute: true }]
      : []),
    ...(intent === "order_creation" || intent === "purchase_intent"
      ? [{ field: "quantity", purpose: "عدد القطع المطلوبة للشراء", isMandatoryForRoute: false }]
      : []),
  ];
}

/**
 * المرحلة 2: حارس تحقق فقط لاختيارات I01.
 * يستقبل البطاقات المساعدة المرشحة من الذكاء الاصطناعي ويرفض غير المتاحة
 * أو غير المسموح بها كمساعدة أو المطابقة للأساسية أو المكررة، ويقصّ عند 3.
 * لا يضيف أي بطاقة من تلقاء نفسه.
 */
export function planExecution(reception: ResolvedIntentOutput, options: PlanExecutionOptions = {}): ExecutionPlan {
  const primaryCardId = INTENT_TO_PRIMARY_CARD[reception.primaryIntent];
  const requestedExtractionFields = determineExtractionRequests(reception.primaryIntent);
  const rawCandidates = options.candidateHelpers ?? reception.helperCardIds ?? [];
  const candidates: Array<{ cardId: CardId; reason: string }> = rawCandidates.map((candidate) =>
    typeof candidate === "string"
      ? { cardId: candidate, reason: "اختيار الذكاء الاصطناعي I01" }
      : candidate,
  );
  const availableSet = options.availableCards ? new Set(options.availableCards) : null;
  const contextualHelperCards: ContextualHelperAttachment[] = [];
  const seenHelperIds = new Set<CardId>([primaryCardId]);

  for (const candidate of candidates) {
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
      ? `تم ربط البطاقة الرئيسية ${primaryCardId} وإرفاق ${contextualHelperCards.length} بطاقة توجيهية مساعدة مختارة من I01 مع ${requestedExtractionFields.length} طلب استخراج بيانات.`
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

import { INTENT_TO_PRIMARY_CARD } from "./intents";
import type { CardId, IntentId, ReceptionOutput, ResolvedIntentOutput } from "./types";

export interface IntentRoutingResult {
  status: "routed" | "clarification_halted";
  primaryIntent: IntentId | null;
  routeId: `route_${IntentId}` | null;
  boundPrimaryCard: CardId | null;
  reception: ReceptionOutput;
  routingReason: string;
}

/** حارس صارم لإنشاء الطلب: يمنع تحويل أي رسالة إلى طلب شراء دون أمر غير مشروط */
export function applyStrictOrderCreationGuard(reception: ResolvedIntentOutput, rawText: string): ResolvedIntentOutput {
  if (reception.primaryIntent !== "order_creation") return reception;
  const lower = rawText.toLowerCase();
  if (lower.includes("بس") || lower.includes("لو") || lower.includes("بكام") || lower.includes("استفسار")) {
    return {
      ...reception,
      primaryIntent: "purchase_intent",
      routeId: "route_purchase_intent",
      customerGoal: "الرغبة في الشراء مع وجود استفسار معلق قبل تأكيد الطلب",
      evidence: {
        ...reception.evidence,
        matchedSignals: [...reception.evidence.matchedSignals, "تخفيض من طلب إلى رغبة شراء لوجود شرط معلق"],
      },
    };
  }
  return reception;
}

/** محرك التوجيه الحتمي لمخرجات الاستقبال */
export function routeCustomerIntent(params: { reception: ReceptionOutput; rawText: string }): IntentRoutingResult {
  if (params.reception.status === "clarification_needed") {
    return {
      status: "clarification_halted",
      primaryIntent: null,
      routeId: null,
      boundPrimaryCard: null,
      reception: params.reception,
      routingReason: `توقف التوجيه بسبب عدم وضوح النية: ${params.reception.clarificationReason}. لا يجوز إسناد بطاقة نية.`,
    };
  }
  const guardedReception = applyStrictOrderCreationGuard(params.reception, params.rawText);
  const boundPrimaryCard = INTENT_TO_PRIMARY_CARD[guardedReception.primaryIntent];
  return {
    status: "routed",
    primaryIntent: guardedReception.primaryIntent,
    routeId: guardedReception.routeId,
    boundPrimaryCard,
    reception: guardedReception,
    routingReason: `تم توجيه المعالجة إلى مسار ${guardedReception.routeId} وإلزام البطاقة ${boundPrimaryCard} حتمياً.`,
  };
}

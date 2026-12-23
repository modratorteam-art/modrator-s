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

/**
 * حارس توافق فقط (بلا أي فحص كلمات): تُرجع الاستقبال كما هي دون تعديل النية.
 * القرار الدلالي داخل I01 وحده؛ الكود هنا لا يقرر ولا يخفّض أي نية.
 */
export function applyStrictOrderCreationGuard(reception: ResolvedIntentOutput): ResolvedIntentOutput {
  return reception;
}

/** حارس ربط حتمي فقط: يربط النية المعتمدة من I01 ببطاقتها الأساسية مباشرةً دون تعديل. */
export function routeCustomerIntent(params: { reception: ReceptionOutput; rawText?: string }): IntentRoutingResult {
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
  const boundPrimaryCard = INTENT_TO_PRIMARY_CARD[params.reception.primaryIntent];
  return {
    status: "routed",
    primaryIntent: params.reception.primaryIntent,
    routeId: params.reception.routeId,
    boundPrimaryCard,
    reception: params.reception,
    routingReason: `تم توجيه المعالجة إلى مسار ${params.reception.routeId} وإلزام البطاقة ${boundPrimaryCard} حتمياً.`,
  };
}

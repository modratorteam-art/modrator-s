import type { ActionDecision, ExecutionPlan, StageThreeAnalysis, UniversalExtractedEntities } from "./types";

export interface EvaluateDecisionInput {
  plan: ExecutionPlan;
  entities: UniversalExtractedEntities;
  stageThreeAnalysis?: StageThreeAnalysis;
  isExplicitConfirmationReceived?: boolean;
}

export function evaluateActionDecision(input: EvaluateDecisionInput): ActionDecision {
  const { plan, entities, stageThreeAnalysis, isExplicitConfirmationReceived = false } = input;
  const missingDataFields: string[] = [];

  const hasPhone = Boolean(entities.contact.normalizedPhone || entities.contact.phoneNumber);
  const hasAddress = Boolean(entities.shipping.rawAddressText || entities.shipping.streetAddress || entities.shipping.governorate);
  const hasName = Boolean(entities.contact.recipientName);

  if (!hasPhone) missingDataFields.push("phoneNumber");
  if (!hasAddress) missingDataFields.push("shippingAddress");
  if (!hasName) missingDataFields.push("recipientName");

  const isOrderDataComplete = missingDataFields.length === 0;
  const contextualNotes = stageThreeAnalysis?.contextualInsights.map((i) => `[${i.sourceCardId}] ${i.summary}`) ?? [];

  if (plan.primaryIntent === "order_tracking") {
    return {
      actionType: "track_order_status",
      requiredNextStep: "الاستعلام عن حالة الشحنة وتقديم آخر تحديث للعميل",
      missingDataFields: entities.signals.orderTrackingNumber ? [] : ["orderTrackingNumber"],
      isOrderDataComplete: false,
      isExplicitConfirmationReceived: false,
      entitiesSnapshot: entities,
      decisionReason: "العميل في مسار تتبع الطلبات ويطلب معرفة حالة الشحنة.",
      ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
    };
  }

  if (plan.primaryIntent === "complaints") {
    return {
      actionType: "escalate_to_human",
      requiredNextStep: "تسجيل تفاصيل الشكوى وعرض الحل أو التوجيه للممثل البشري",
      missingDataFields: [],
      isOrderDataComplete: false,
      isExplicitConfirmationReceived: false,
      entitiesSnapshot: entities,
      decisionReason: "تم تصنيف الرسالة كشكوى تستدعي حل المشكلة أو تصعيدها للمسؤول البشري.",
      ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
    };
  }

  if (plan.primaryIntent === "order_creation") {
    if (!isOrderDataComplete) {
      return {
        actionType: "collect_order_data",
        requiredNextStep: `طلب استكمال البيانات المفقودة: ${missingDataFields.join(" و ")}`,
        missingDataFields,
        isOrderDataComplete: false,
        isExplicitConfirmationReceived: false,
        entitiesSnapshot: entities,
        decisionReason: "العميل يرغب في تأكيد الطلب لكن تنقصه بيانات الشحن الأساسية.",
        ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
      };
    }

    if (!isExplicitConfirmationReceived) {
      return {
        actionType: "summarize_order_for_confirmation",
        requiredNextStep: "عرض ملخص تفاصيل الطلب والعنوان والتكلفة لانتظار موافقة العميل الصريحة",
        missingDataFields: [],
        isOrderDataComplete: true,
        isExplicitConfirmationReceived: false,
        entitiesSnapshot: entities,
        decisionReason: "بيانات الطلب مكتملة ويجب عرض الملخص أولاً ولا يجوز الإنشاء التلقائي دون موافقة العميل الصريحة.",
        ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
      };
    }

    return {
      actionType: "commit_order_request",
      requiredNextStep: "تفويض إنشاء الطلب بعد اكتمال البيانات وورود الموافقة الصريحة للعميل",
      missingDataFields: [],
      isOrderDataComplete: true,
      isExplicitConfirmationReceived: true,
      entitiesSnapshot: entities,
      decisionReason: "اكتملت جميع بيانات الشحن مع ورود موافقة وتأكيد العميل الصريح.",
      ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
    };
  }

  // في مسار الرغبة في الشراء وباقي النوايا، يُحظر قطعياً أي إجراء إنشاء طلب
  return {
    actionType: "answer_inquiry",
    requiredNextStep: "الإجابة عن الاستفسار التجاري ومساعدة العميل دون فتح إجراءات إنشاء طلب",
    missingDataFields: [],
    isOrderDataComplete,
    isExplicitConfirmationReceived: false,
    entitiesSnapshot: entities,
    decisionReason: `المحادثة في مسار ${plan.primaryIntent} التوجيهي، ولا يجوز تحويل الرغبة إلى إجراء حجز أو إنشاء طلب.`,
    ...(contextualNotes.length > 0 ? { contextualNotes } : {}),
  };
}

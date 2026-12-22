import type { ActionDecision, ExecutionPlan, UniversalExtractedEntities } from "./types";

export interface EvaluateDecisionInput {
  plan: ExecutionPlan;
  entities: UniversalExtractedEntities;
  isExplicitConfirmationReceived?: boolean;
}

export function evaluateActionDecision(input: EvaluateDecisionInput): ActionDecision {
  const { plan, entities, isExplicitConfirmationReceived = false } = input;
  const missingDataFields: string[] = [];
  const hasPhone = Boolean(entities.contact.normalizedPhone || entities.contact.phoneNumber);
  const hasAddress = Boolean(entities.shipping.rawAddressText || entities.shipping.streetAddress || entities.shipping.governorate);
  const hasName = Boolean(entities.contact.recipientName);
  if (!hasPhone) missingDataFields.push("phoneNumber");
  if (!hasAddress) missingDataFields.push("shippingAddress");
  if (!hasName) missingDataFields.push("recipientName");
  const isOrderDataComplete = missingDataFields.length === 0;

  if (plan.primaryIntent === "order_tracking") {
    return {
      actionType: "track_order_status",
      requiredNextStep: "الاستعلام عن حالة الشحنة وتقديم آخر تحديث للعميل",
      missingDataFields: entities.signals.orderTrackingNumber ? [] : ["orderTrackingNumber"],
      isOrderDataComplete: false,
      isExplicitConfirmationReceived: false,
      entitiesSnapshot: entities,
      decisionReason: "العميل في مسار تتبع الطلبات ويطلب معرفة حالة الشحنة.",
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
      decisionReason: "تم تصنيف الرسالة كشكوى تستدعي حل المشكلة أو تصعيدها.",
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
        decisionReason: "البيانات مكتملة، ويجب عرض الملخص أولاً دون إنشاء تلقائي قبل تأكيد العميل.",
      };
    }
    return {
      actionType: "commit_order_request",
      requiredNextStep: "إحالة بيانات الطلب المكتملة والمؤكدة إلى مرحلة التنفيذ",
      missingDataFields: [],
      isOrderDataComplete: true,
      isExplicitConfirmationReceived: true,
      entitiesSnapshot: entities,
      decisionReason: "البيانات مكتملة مع ورود تأكيد صريح من العميل.",
    };
  }
  if (plan.primaryIntent === "purchase_intent") {
    return {
      actionType: "answer_inquiry",
      requiredNextStep: "تقديم السعر والتوفر وتوضيح خيارات الطلب المتاحة",
      missingDataFields: [],
      isOrderDataComplete,
      isExplicitConfirmationReceived: false,
      entitiesSnapshot: entities,
      decisionReason: "نية شراء استكشافية؛ يمنع في هذا المسار تلخيص الطلب أو اعتماده.",
    };
  }
  return {
    actionType: "answer_inquiry",
    requiredNextStep: "الرد على استفسار العميل استناداً إلى البطاقة الرئيسية والمعلومات المؤكدة",
    missingDataFields: [],
    isOrderDataComplete: false,
    isExplicitConfirmationReceived: false,
    entitiesSnapshot: entities,
    decisionReason: `معالجة استفسار العميل ضمن مسار ${plan.primaryIntent}.`,
  };
}

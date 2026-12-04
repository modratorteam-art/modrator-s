import type { GuidanceCardType, GuidanceScope } from "./types";

export type GuidanceCapability = {
  id: string;
  stage: string;
  responsibility: string;
  cardTypes: GuidanceCardType[];
  scopes: GuidanceScope[];
  effect: "facts" | "behavior" | "safe_routing";
  supported: boolean;
  restrictions: string[];
};

/** Only capabilities represented by current code paths are listed as supported. */
export const GUIDANCE_CAPABILITIES: readonly GuidanceCapability[] = [
  {
    id: "G15.store_context",
    stage: "G15",
    responsibility: "تحميل سياسات المتجر ومناطق الشحن قبل اتخاذ القرار",
    cardTypes: ["conditional_fact"],
    scopes: ["global", "shipping"],
    effect: "facts",
    supported: true,
    restrictions: [
      "لا يمكنها اختراع سعر أو مدة غير مسجلة",
      "تخضع كل الأرقام لـ Claims Verification",
    ],
  },
  {
    id: "K17.response_behavior",
    stage: "K17",
    responsibility: "صياغة الرد النهائي من سياق وحقائق معتمدة",
    cardTypes: ["conditional_fact", "behavior_rule"],
    scopes: [
      "global",
      "product",
      "shipping",
      "purchase",
      "order_manage",
      "objection",
      "clarification",
    ],
    effect: "behavior",
    supported: true,
    restrictions: ["لا تتجاوز verifyClaims", "لا تنفذ عمليات أو تعدل قاعدة البيانات"],
  },
  {
    id: "C15.default_product",
    stage: "C15",
    responsibility: "تحديد منتج افتراضي للمحادثة أو توجيه قواعد مطابقة الأصناف قبل خطوة التسعير",
    cardTypes: ["behavior_rule", "conditional_fact"],
    scopes: ["product", "purchase"],
    effect: "behavior",
    supported: true,
    restrictions: [
      "يُستخدم المنتج الافتراضي فقط عند طلب منتج أو شراء بلا منتج محدد",
      "معرّف المنتج يطابق منتجًا نشطًا حقيقيًا في مساحة العمل",
      "لا يتجاوز التسعير أو تدقيق الادعاءات",
    ],
  },
  {
    id: "C15.product_matching",
    stage: "C15",
    responsibility: "توجيه قواعد مطابقة أسماء المنتجات الفعلية قبل التسعير",
    cardTypes: ["behavior_rule", "conditional_fact"],
    scopes: ["global", "product", "purchase"],
    effect: "behavior",
    supported: true,
    restrictions: [
      "لا تختار سوى معرفات المنتجات الموجودة في الكتالوج الفعّال",
      "لا تدخل الأسعار في طلب المطابقة",
      "لا تتجاوز اختيار العميل الصريح أو تسعير المحرك",
    ],
  },
  {
    id: "K11.safe_handover",
    stage: "K11",
    responsibility: "إحالة الحالات الحساسة أو غير المدعومة إلى موظف",
    cardTypes: ["routing_override", "behavior_rule"],
    scopes: ["global", "shipping", "purchase", "order_manage", "objection", "clarification"],
    effect: "safe_routing",
    supported: true,
    restrictions: ["الإحالة فقط؛ لا تمنع بوابة الإرسال ولا idempotency", "لا تُستخدم لتجاوز claims"],
  },
];

export function getCapability(id: string) {
  return GUIDANCE_CAPABILITIES.find((c) => c.id === id) ?? null;
}

export function isCapabilitySupported(
  card: Pick<
    { target_capability: string; card_type: GuidanceCardType; scope: GuidanceScope },
    "target_capability" | "card_type" | "scope"
  >,
) {
  const capability = getCapability(card.target_capability);
  return (
    !!capability &&
    capability.supported &&
    capability.cardTypes.includes(card.card_type) &&
    capability.scopes.includes(card.scope)
  );
}

export function capabilityFor(cardType: GuidanceCardType, scope: GuidanceScope) {
  return (
    GUIDANCE_CAPABILITIES.find(
      (c) => c.supported && c.cardTypes.includes(cardType) && c.scopes.includes(scope),
    ) ?? null
  );
}

import { DEFINED_CARD_IDS, INTENT_IDS, type CardDefinition, type CardId } from "./types";

const names: Record<CardId, string> = {
  card_greeting: "التحية والترحيب",
  card_product_inquiry: "الاستفسار عن المنتجات",
  card_purchase_intent: "الرغبة في الشراء",
  card_order_creation: "إنشاء الطلب",
  card_order_tracking: "متابعة الطلب وإدارته",
  card_complaints: "الشكاوى والاعتراضات",
  card_shipping_policy: "سياسة الشحن والتوصيل",
  card_warranty_policy: "سياسة الضمان والاستبدال",
  card_general_topics: "المواضيع العامة والأخرى",
  card_customer_reception: "استقبال العميل وتحليل السياق الأولي",
  card_response_voice: "طريقة وصوت الرد",
  card_offers_discounts: "العروض والخصومات",
};

const intentByCard: Partial<Record<CardId, (typeof INTENT_IDS)[number]>> = {
  card_greeting: "greeting",
  card_product_inquiry: "product_inquiry",
  card_purchase_intent: "purchase_intent",
  card_order_creation: "order_creation",
  card_order_tracking: "order_tracking",
  card_complaints: "complaints",
  card_shipping_policy: "shipping_policy",
  card_warranty_policy: "warranty_policy",
  card_general_topics: "general_topics",
};

const descriptions: Record<CardId, string> = {
  card_greeting: "رسائل التحية والترحيب وبدء المحادثة والسلام والسؤال عن الحال الخالية من أي طلب تجاري.",
  card_product_inquiry: "الأسئلة عن مواصفات المنتجات ومميزاتها وتوافرها وأسعارها المعلنة في الكتالوج.",
  card_purchase_intent: "استفسارات إبداء الرغبة الشرائية والاستفسار عن الشراء دون طلب تنفيذ طلب فعلي.",
  card_order_creation: "رسائل طلب الشراء الصريح وتقديم تفاصيل الشحن واعتماد الطلب بعد اكتمال البيانات.",
  card_order_tracking: "الاستعلام عن حالة شحنة سابقة، مواعيد التسليم، أو التعديل على طلب قائم.",
  card_complaints: "رسائل استياء العميل، مشاكل الشحنات والمنتجات، والاعتراض على الخدمة.",
  card_shipping_policy: "استفسارات مناطق التوصيل، التكاليف المعتمدة، مواعيد الشحن العامة.",
  card_warranty_policy: "استفسارات شروط الاسترجاع والاستبدال وسياسات عيوب التصنيع المعتمدة.",
  card_general_topics: "الأسئلة والحوارات العامة الخارجة عن التصنيفات المحددة لمنتجات وخدمات المتجر.",
  card_customer_reception: "إرشادات الاستقبال وتحديد السياق الأولي للعميل عند مدخل خط المعالجة.",
  card_response_voice: "إرشادات النبرة والأسلوب المعتمد واللغة التعبيرية لصياغة الرد النهائي.",
  card_offers_discounts: "مرجع سياقي لإرشادات الخصومات والعروض يرافق بطاقة النية الملائمة.",
};

export const DEFINED_CARDS_REGISTRY: readonly CardDefinition[] = DEFINED_CARD_IDS.map((id) => {
  const intent = intentByCard[id];
  const base = {
    id,
    nameAr: names[id],
    category:
      id === "card_customer_reception" || id === "card_response_voice"
        ? ("phase" as const)
        : id === "card_offers_discounts"
          ? ("flexible" as const)
          : ("intent" as const),
    description: descriptions[id],
    allowedAsHelper: true,
    prohibitions:
      id === "card_purchase_intent"
        ? ["ممنوع إنشاء الطلب أو استدعاء عملية حفظ الأوردر."]
        : id === "card_order_creation"
          ? ["لا تنشئ طلباً قبل اكتمال البيانات والتحقق منها."]
          : [],
  };
  return intent ? { ...base, defaultPrimaryForIntent: intent } : base;
});

export function getCardDefinition(id: CardId): CardDefinition {
  const definition = DEFINED_CARDS_REGISTRY.find((card) => card.id === id);
  if (!definition) throw new Error(`Unknown card id: ${id}`);
  return definition;
}

export function isValidCardId(id: string): id is CardId {
  return (DEFINED_CARD_IDS as readonly string[]).includes(id);
}

export function getAllowedHelperCards(): CardDefinition[] {
  return DEFINED_CARDS_REGISTRY.filter((card) => card.allowedAsHelper).map((card) => ({
    ...card,
    prohibitions: [...card.prohibitions],
  }));
}

export function isCardAllowedAsHelper(id: CardId): boolean {
  return getCardDefinition(id).allowedAsHelper;
}

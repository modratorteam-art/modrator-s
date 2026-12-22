import { DEFINED_CARD_IDS, INTENT_IDS, type CardDefinition, type CardId } from "./types";

const names: Record<CardId, string> = {
  card_greeting: "التحية والاستقبال",
  card_product_inquiry: "الاستفسار عن المنتجات",
  card_purchase_intent: "الرغبة في الشراء",
  card_order_creation: "إنشاء الطلب",
  card_order_tracking: "متابعة حالة وشحن الطلب",
  card_complaints: "الشكاوى واعتراضات العميل",
  card_shipping_policy: "سياسة ومواعيد وأسعار الشحن",
  card_warranty_policy: "سياسة الضمان والاستبدال",
  card_general_topics: "المواضيع العامة والخارجة عن المتجر",
  card_customer_reception: "استقبال العميل وتحديد النية",
  card_response_voice: "طريقة وأسلوب ونبرة الرد",
  card_offers_discounts: "العروض والخصومات والتخفيضات",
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
  card_greeting: "توجيه التحية والاستقبال وفق سياق المحادثة.",
  card_product_inquiry: "الإجابة عن أسئلة المنتجات اعتماداً على الحقائق الموثوقة.",
  card_purchase_intent: "استكشاف الرغبة الشرائية وحسم التردد دون إنشاء طلب.",
  card_order_creation: "جمع بيانات العميل وإنشاء الطلب بعد اكتمالها والتحقق منها.",
  card_order_tracking: "الاستعلام عن حالة الطلب ومعلومات الشحن الموثقة.",
  card_complaints: "التعامل مع الشكاوى والاعتراضات والتصعيد عند الحاجة.",
  card_shipping_policy: "توضيح سياسة الشحن ومواعيده وأسعاره المعتمدة.",
  card_warranty_policy: "توضيح سياسة الضمان والاستبدال الموثقة.",
  card_general_topics: "التعامل مع المواضيع العامة خارج نطاق المتجر.",
  card_customer_reception: "استقبال الرسالة وتحديد النية والسياق.",
  card_response_voice: "ضبط أسلوب ونبرة كل رد.",
  card_offers_discounts: "إضافة معلومات العروض السياقية الموثقة فقط.",
};

export const DEFINED_CARDS_REGISTRY: readonly CardDefinition[] = DEFINED_CARD_IDS.map((id) => {
  const intent = intentByCard[id];
  const base = {
    id,
    nameAr: names[id],
    category: id === "card_customer_reception" || id === "card_response_voice" ? "phase" as const : id === "card_offers_discounts" ? "flexible" as const : "intent" as const,
    description: descriptions[id],
    allowedAsHelper: true,
    prohibitions: id === "card_purchase_intent" ? ["ممنوع إنشاء الطلب أو استدعاء عملية حفظ الأوردر."] : id === "card_order_creation" ? ["لا تنشئ طلباً قبل اكتمال البيانات والتحقق منها."] : [],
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
  return DEFINED_CARDS_REGISTRY.filter((card) => card.allowedAsHelper).map((card) => ({ ...card, prohibitions: [...card.prohibitions] }));
}

export function isCardAllowedAsHelper(id: CardId): boolean {
  return getCardDefinition(id).allowedAsHelper;
}

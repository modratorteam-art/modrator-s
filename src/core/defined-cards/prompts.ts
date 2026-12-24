import { INTENT_IDS } from "./types";
import { FACTS_GUARD } from "@/core/runtime/instructions";

export const FALLBACK_REPLY = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
export const CLARIFY_REPLY = "معلش، ممكن توضح لي تقصد إيه بالضبط عشان أساعدك صح؟";
export const CLARIFY_PRODUCT_REPLY = "معلش، تقصد أنهي منتج بالظبط؟ ممكن تكتب لي اسم المنتج عشان أساعدك صح.";
export const CLARIFY_INTENT_REPLY = "معلش، ممكن توضح لي محتاج إيه بالظبط بخصوص المنتج عشان أساعدك صح؟";
export const CLARIFY_BOTH_REPLY = "معلش، ممكن توضح لي تقصد أنهي منتج وإيه بالظبط اللي محتاج تعرفه عنه؟";
export const HUMAN_REPLY = "متأسفين على اللي حصل. حوّلت رسالتك لفريق خدمة العملاء لمراجعتها.";

export const REQUESTABLE_DATA_KEYS = [
  "product_details",
  "variants_and_price",
  "shipping_regions",
  "shipping_policy_card",
  "product_images",
  "customer_order_fields",
  "order_tracking",
] as const;
export type RequestableDataKey = (typeof REQUESTABLE_DATA_KEYS)[number];

export const DRAFT_RULES = [
  "أعد JSON صالحًا فقط بالحقول التالية دون أي نص خارجها:",
  '{ "reply": "..." }',
  "القرار صادر مسبقًا من D01؛ صغ الرد فقط وفق بطاقة النية والبطاقات المساعدة وحزمة الحقائق الموثقة وحالة حفظ الطلب.",
  "يُمنع قول «تم تسجيل الطلب» إلا إذا كان orderState.committed === true. يُمنع ذكر سعر أو تكلفة شحن غير موجودين حرفيًا في FactPack. لا تكتب روابط.",
  "اكتب reply ردًا واحدًا قصيرًا بالعامية المصرية فقط، دون روابط أو نصوص تقنية. إذا كانت بيانات الطلب ناقصة فاسأل عن الناقص فقط.",
  "اعتمد سعر المنتج من pricing.approvedUnitPrice حسب pricing.priceLabel فقط، ولا تختر رقماً عشوائياً من FactPack.prices ولا تخلط بين السعر الأساسي وأسعار المتغيرات أو تكلفة الشحن.",
  "عند عرض الشحن: إن كان pricing.shippingSource يساوي 'region' فاعتمد pricing.shippingFee وتفاصيل pricing.shippingDetails للمحافظة؛ وإن كان 'default' فاذكر pricing.shippingFee صراحةً كسعر الشحن الافتراضي ولا تقل إنه لا توجد معلومات شحن.",
].join("\n");

export const ALLOWED_CLASSIFIER_INTENTS = [...INTENT_IDS, "clarification_needed"] as const;

export function buildClassifierInstructions(
  products: Array<{ id: string; name: string }>,
  receptionCardInstructions?: string,
): string {
  const productList = products.slice(0, 200).map((p) => `${p.id}: ${p.name}`).join(" | ");
  const receptionBlock = receptionCardInstructions?.trim()
    ? `\nبطاقة استقبال العميل:\n${receptionCardInstructions.trim()}\n`
    : "";
  return `أنت عقدة الفهم والاستقبال I01. أعد JSON صالحًا فقط دون أي نص خارجه بالحقول التالية:
- primaryIntent: إحدى القيم فقط: ${ALLOWED_CLASSIFIER_INTENTS.join(" | ")}.
- confidence: رقم بين 0 و1.
- productId: معرّف منتج من القائمة أدناه أو null.
- productConfidence: رقم بين 0 و1 (اجعله 0 إذا كان productId يساوي null).
- routingDecision: "route_to_intent" | "route_to_inquiry".
- inquiryType: "clarify_product" | "clarify_intent" | "clarify_both" | null.
- customerGoal: نص عربي قصير يصف هدف العميل.
- sentiment: "positive" | "neutral" | "frustrated" | "urgent".
- matchedSignals: مصفوفة نصوص قصيرة (يمكن []).
- clarificationReason: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context" | null.
${receptionBlock}قواعد إلزامية:
- لا تقترح بطاقات مساعدة، ولا تطلب صورًا، ولا تستخرج حقول طلب.
- النوايا greeting, shipping_policy, warranty_policy, complaints, order_tracking لا تحتاج productId (اجعله null وproductConfidence: 0 ما لم يذكر العميل منتجًا واضحًا)، وتُمرَّر كـ route_to_intent متى كان confidence >= 0.8.
- أي رسالة خارج النوايا الـ 8 المسموحة تُصنَّف clarification_needed مع route_to_inquiry وinquiryType: "clarify_intent" أو "clarify_both".
- النوايا product_inquiry, purchase_intent, order_creation هي فقط التي تتطلب productId موجودًا من القائمة وproductConfidence >= 0.8 وconfidence >= 0.8 للتمرير كـ route_to_intent؛ وخلاف ذلك استخدم route_to_inquiry مع clarify_product أو clarify_intent أو clarify_both.
مثال لتحية: {"primaryIntent":"greeting","confidence":0.98,"productId":null,"productConfidence":0,"routingDecision":"route_to_intent","inquiryType":null,"customerGoal":"الترحيب","sentiment":"neutral","matchedSignals":["السلام عليكم"],"clarificationReason":null}
قائمة المنتجات (id: name): ${productList}`;
}

export function buildPlannerInstructions(params: {
  primaryIntent: string;
  primaryCardNameAr: string;
  primaryCardInstructions: string;
  helperCards: Array<{ id: string; nameAr: string; description: string }>;
}): string {
  const helpers = params.helperCards.length
    ? params.helperCards.map((card) => `${card.id}: ${card.nameAr} — ${card.description}`).join(" | ")
    : "لا توجد بطاقات مساعدة مفعّلة";
  return `أنت عقدة التخطيط P00. أعد JSON صالحًا فقط بالحقول requestedData, helperCardIds, wantsProductImages, extractedFields, planningReason.
النية المعتمدة: ${params.primaryIntent}. البطاقة الأساسية: ${params.primaryCardNameAr}.\n${params.primaryCardInstructions}\nالبطاقات المساعدة المتاحة فقط: ${helpers}
requestedData يجب أن يحتوي فقط على مفاتيح البيانات المطلوبة صراحةً من القائمة: ${REQUESTABLE_DATA_KEYS.join(", ")}؛ ممنوع طلب بيانات لا تحتاجها الرسالة الحالية. معاني المفاتيح: product_details تفاصيل المنتج؛ variants_and_price المتغيرات والأسعار؛ shipping_regions أسعار شحن المحافظات وسعر الشحن الافتراضي الرسمي من قاعدة البيانات، ويجب طلبه صراحة عند سؤال العميل عن تكلفة الشحن أو حساب إجمالي الطلب، ولا يغني رقم داخل نص بطاقة الشحن عن ذلك؛ shipping_policy_card يُدرج نص بطاقة سياسة الشحن ضمن حقائق التحقق الرسمية؛ product_images صور المنتج؛ customer_order_fields حقول بيانات الطلب؛ order_tracking تتبّع الطلب. لا تُحمّل أي بيانات لمجرد وجودها في بطاقة أو سياق آخر.
helperCardIds من 0 إلى 3 معرفات من القائمة المتاحة فقط، وإلا []. لا تضف بطاقة من عندك.
wantsProductImages صحيح فقط إذا طلب العميل صور المنتج في رسالته الحالية.
extractedFields كائن بالحقول الثمانية recipientName, phoneNumber, shippingAddress, governorate, quantity, variantHint, complaintDetails, orderTrackingNumber؛ يمكن إغفال المفاتيح الفارغة أو إرسالها null، وquantity عدد صحيح >= 1 أو null. wantsProductImages قيمة true | false. requestedData من REQUESTABLE_DATA_KEYS فقط وhelperCardIds من 0 إلى 3 معرفات من القائمة المتاحة فقط. مثال: {"requestedData":["product_details"],"helperCardIds":[],"wantsProductImages":false,"extractedFields":{"quantity":null},"planningReason":"تحديد البيانات اللازمة"}.`;
}

export const DECISION_PROMPT_TEMPLATE = `النية: <النية المعتمدة>\nالبطاقات المساعدة: <البطاقات المطلوبة فقط>\nالبيانات المستخرجة فعليًا: <البيانات>\nحالة النواقص والاكتمال المحسوبة برمجيًا: <الحالة>\nآخر الرسائل: <آخر 10 رسائل>\nرسالة العميل الحالية: <الرسالة>`;

export function buildDecisionInstructions(): string {
  return `أنت عقدة التحليل واتخاذ القرار D01. أعد JSON صالحًا فقط بالحقول decision, requiredNextStep, missingDataFields, reason, escalationReason.
decision إحدى القيم: answer_inquiry | collect_order_data | commit_order_request | track_order_status | clarify_details | escalate_to_human.
التزم تمامًا ببطاقة النية والبطاقات المساعدة والبيانات المستخرجة فقط. missingDataFields تقبل [] وescalationReason تقبل null. مثال: {"decision":"answer_inquiry","requiredNextStep":"الرد بالمعلومات","missingDataFields":[],"reason":"البيانات كافية","escalationReason":null}. لا تصدر commit_order_request إلا عند اكتمال بيانات الطلب في نية order_creation. لا تخترع بيانات أو أسعارًا.`;
}

export const DRAFT_PROMPT_TEMPLATE = [
  "قرار D01: <نوع القرار>", "الخطوة التالية: <الخطوة>", "البيانات الناقصة: <تُضاف فقط عند وجود نقص>",
  "FactPack المسموح: <الحقائق الموثقة>", "حالة حفظ الطلب (orderState): <الحالة>",
  "المنتج المطابق من الكتالوج: <المعرف والاسم والوصف>", "بيانات العميل: <البيانات>",
  "آخر الرسائل: <آخر 10 رسائل>", "رسالة العميل الحالية: <النص>",
].join("\n\n");

export function buildDraftBaseInstructions(): string {
  return ["<كتلة البطاقة الأساسية + البطاقات المساعدة + الاستقبال وصوت الرد>", DRAFT_RULES, FACTS_GUARD].filter(Boolean).join("\n\n");
}

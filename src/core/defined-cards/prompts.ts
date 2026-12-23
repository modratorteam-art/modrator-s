import { INTENT_IDS } from "./types";
import { FACTS_GUARD } from "@/core/runtime/instructions";

export const FALLBACK_REPLY = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
export const CLARIFY_REPLY = "معلش، ممكن توضح لي تقصد إيه بالضبط عشان أساعدك صح؟";
export const CLARIFY_PRODUCT_REPLY = "معلش، تقصد أنهي منتج بالظبط؟ ممكن تكتب لي اسم المنتج عشان أساعدك صح.";
export const CLARIFY_INTENT_REPLY = "معلش، ممكن توضح لي محتاج إيه بالظبط بخصوص المنتج عشان أساعدك صح؟";
export const CLARIFY_BOTH_REPLY = "معلش، ممكن توضح لي تقصد أنهي منتج وإيه بالظبط اللي محتاج تعرفه عنه؟";
export const HUMAN_REPLY = "متأسفين على اللي حصل. حوّلت رسالتك لفريق خدمة العملاء لمراجعتها.";

export const DRAFT_RULES = [
  "أعد JSON صالحًا فقط بالحقول التالية دون أي نص خارجها:",
  '{ "decision": "answer_inquiry" | "collect_order_data" | "commit_order_request" | "clarify_details" | "escalate_to_human", "reply": "...", "escalationReason": null | "..." }',
  "بطاقة النية الأساسية والبطاقات المساعدة المرفقة هي التي تقود التصرف داخل النية وصياغة الرد؛ التزم بها حرفيًا، مع التزام مطلق بـ FactPack وorderState المرسلين من الباك إند.",
  "يُمنع قول «تم تسجيل الطلب» إلا إذا كان orderState.committed === true. يُمنع ذكر سعر أو تكلفة شحن غير موجودين حرفيًا في FactPack. لا تكتب روابط.",
  "اكتب reply ردًا واحدًا قصيرًا بالعامية المصرية. نفّذ decision المختار فقط. إذا كانت بيانات الطلب ناقصة فاسأل عن الناقص فقط في reply.",
].join("\n");

export const ALLOWED_CLASSIFIER_INTENTS = [...INTENT_IDS, "clarification_needed"] as const;

export function buildClassifierInstructions(
  products: Array<{ id: string; name: string }>,
  receptionCardInstructions?: string,
  helperCards?: Array<{ id: string; nameAr: string }>,
): string {
  const productList = products
    .slice(0, 200)
    .map((p) => `${p.id}: ${p.name}`)
    .join(" | ");
  const receptionBlock = receptionCardInstructions?.trim()
    ? `\nبطاقة استقبال العميل:\n${receptionCardInstructions.trim()}\n`
    : "";
  const helperBlock = helperCards?.length
    ? `\nالبطاقات المساعدة المتاحة (id: الاسم): ${helperCards
        .map((card) => `${card.id}: ${card.nameAr}`)
        .join(" | ")}`
    : "";
  return `أنت مصنف نية ومنتج فقط (العقدة I01). أعد JSON صالحًا فقط بالحقول:
  primaryIntent, confidence, productId, productConfidence, routingDecision, inquiryType, customerGoal, sentiment, matchedSignals, clarificationReason, helperCardIds, wantsProductImages, extractedFields.
  ${receptionBlock}${helperBlock}
  النوايا المسموحة: ${ALLOWED_CLASSIFIER_INTENTS.join(", ")}.
  - confidence: رقم بين 0 و 1 يمثل ثقتك في النية فقط.
  - productId: معرف المنتج الحرفي (id) من قائمة المنتجات أدناه فقط، أو null إذا لم تتأكد. يُمنع اختلاق أي معرف غير موجود.
  - productConfidence: رقم بين 0 و 1 يمثل ثقتك في تحديد المنتج بالضبط (0 إذا كان productId يساوي null).
  - شرط routingDecision = "route_to_intent" هو أن تكون confidence >= 0.8 و primaryIntent ليست clarification_needed و productId != null و productConfidence >= 0.8.
  - خلاف ذلك يجب أن تكون routingDecision = "route_to_inquiry" مع inquiryType:
    - "clarify_product" إذا كانت النية واضحة لكن المنتج غير مؤكد أو أقل من 0.8.
    - "clarify_intent" إذا كان المنتج واضحًا لكن النية غير واضحة أو أقل من 0.8.
    - "clarify_both" إذا كان كلاهما أقل من 0.8 أو غير محددين.
  - إذا كان routingDecision = "route_to_intent" اجعل inquiryType = null.
  - helperCardIds: مصفوفة من 0 إلى 3 معرفات من قائمة البطاقات المساعدة أعلاه فقط إذا كان سؤال العميل الحالي يستدعيها فعلًا، وإلا مصفوفة فارغة.
  - wantsProductImages: true فقط إذا طلب العميل صور المنتج صراحةً أو ضمنيًا في رسالته الحالية، وإلا false.
  - extractedFields: كائن بالحقول { recipientName, phoneNumber, shippingAddress, governorate, quantity, variantHint, complaintDetails, orderTrackingNumber } بقيمة null لما لم يرد في الرسالة الحالية.
  - لا تصنف الاستفسار عن السعر أو التوفر أو الشحن كطلب إنشاء أوردر.
  - لا تصنف الشكوى كاستفسار عادي.
  قائمة المنتجات (id: name): ${productList}`;
}

export const DRAFT_PROMPT_TEMPLATE = [
  "القرار المطلوب: <نوع القرار>",
  "الهدف: <الخطوة المطلوبة التالية>",
  "البيانات الناقصة: <تُضاف فقط عند وجود نقص>",
  "FactPack المسموح: <الأسعار والأرقام والهواتف والسياسات الموثقة من قاعدة البيانات>",
  "حالة حفظ الطلب (orderState): <committed وmissingFields وحاجة اختيار المتغير أو منطقة الشحن>",
  "المنتج المطابق من الكتالوج: <المعرف والاسم والوصف>",
  "بيانات الطلب التي ذكرها العميل (استخدمها فقط عند تلخيص الطلب): <الاسم، الهاتف، المحافظة، العنوان، الكمية>",
  "آخر الرسائل: <آخر 10 رسائل في المحادثة>",
  "رسالة العميل الحالية: <نص الرسالة الحالية>",
].join("\n\n");

export function buildDraftBaseInstructions(tone?: string): string {
  const toneBlock = tone?.trim() ? `\nنبرة المتجر (أسلوب فقط): ${tone.trim()}` : "";
  return [
    "<كتلة البطاقة الأساسية + البطاقات المساعدة + الاستقبال وصوت الرد>",
    toneBlock,
    DRAFT_RULES,
    FACTS_GUARD,
  ]
    .filter(Boolean)
    .join("\n\n");
}

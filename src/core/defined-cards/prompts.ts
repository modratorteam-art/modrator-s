import { INTENT_IDS } from "./types";
import { FACTS_GUARD } from "@/core/runtime/instructions";

export const FALLBACK_REPLY = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
export const CLARIFY_REPLY = "معلش، ممكن توضح لي تقصد إيه بالضبط عشان أساعدك صح؟";
export const HUMAN_REPLY = "متأسفين على اللي حصل. حوّلت رسالتك لفريق خدمة العملاء لمراجعتها.";

export const DRAFT_RULES =
  "اكتب ردًا واحدًا قصيرًا بالعامية المصرية. نفّذ القرار المحدد فقط. لا تضف سعرًا أو رقم هاتف أو وعدًا زمنيًا غير موجود حرفيًا في FactPack، ولا تكتب روابط. إذا كانت بيانات الطلب ناقصة فاسأل عن الناقص فقط. لا تنشئ طلبًا ولا تقل إنه تم تسجيله إلا إذا كان القرار commit_order_request ونجح الحفظ بالفعل.";

export const ALLOWED_CLASSIFIER_INTENTS = [...INTENT_IDS, "clarification_needed"] as const;

export function buildClassifierInstructions(productNames: string[]): string {
  return `أنت مصنف نوايا فقط. أعد JSON صالحًا فقط بالحقول primaryIntent, confidence, customerGoal, sentiment, intendedProductHint, matchedSignals, clarificationReason. النوايا المسموحة: ${ALLOWED_CLASSIFIER_INTENTS.join(", ")}. استخدم clarification_needed وثقة منخفضة عندما لا يتضح المقصود. لا تصنف الاستفسار عن السعر أو التوفر أو الشحن كطلب إنشاء أوردر. لا تصنف الشكوى كاستفسار عادي. intendedProductHint يجب أن يكون اسمًا حرفيًا من قائمة المنتجات التالية أو null. لا تستنتج منتجًا غير موجود. قائمة المنتجات: ${productNames.slice(0, 200).join(" | ")}`;
}

export const DRAFT_PROMPT_TEMPLATE = [
  "القرار المطلوب: <نوع القرار>",
  "الهدف: <الخطوة المطلوبة التالية>",
  "البيانات الناقصة: <تُضاف فقط عند وجود نقص>",
  "FactPack المسموح: <الأسعار والأرقام والهواتف والسياسات الموثقة من قاعدة البيانات>",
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

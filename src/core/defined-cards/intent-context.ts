import type { IntendedProductReference } from "./types";

/** تطبيع نصوص العامية المصرية والأخطاء الإملائية الشائعة */
export function normalizeEgyptianArabic(input: string): string {
  return input
    .trim()
    .replace(/[إأآا]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/(.)\1{2,}/g, "$1")
    .replace(/[\u064B-\u065F]/g, "")
    .toLowerCase();
}

export type AssistantQuestionType =
  | "catalog_details"
  | "send_images"
  | "confirm_order"
  | "shipping_address"
  | "general"
  | "none";

export interface ConversationalAnchor {
  questionType: AssistantQuestionType;
  rawQuestion: string | null;
}

/** استخراج مرساة الحوار من آخر رسالة للمساعد لفهم الردود المقتضبة */
export function extractConversationalAnchor(
  recentMessages: Array<{ role: string; text: string }>,
): ConversationalAnchor {
  for (let index = recentMessages.length - 1; index >= 0; index -= 1) {
    const message = recentMessages[index];
    if (message && message.role === "assistant") {
      const normalized = normalizeEgyptianArabic(message.text);
      if (normalized.includes("صور") || normalized.includes("ابعتهالك") || normalized.includes("تشوفها")) {
        return { questionType: "send_images", rawQuestion: message.text };
      }
      if (normalized.includes("عنوان") || normalized.includes("تليفون") || normalized.includes("بيانات الشحن") || normalized.includes("محافظه")) {
        return { questionType: "shipping_address", rawQuestion: message.text };
      }
      if (normalized.includes("ناكد الطلب") || normalized.includes("نسجل الطلب") || normalized.includes("تسجيل الطلب") || normalized.includes("احجزه لحضرتك") || normalized.includes("نشحنه")) {
        return { questionType: "confirm_order", rawQuestion: message.text };
      }
      if (normalized.includes("تفاصيل") || normalized.includes("مقاس") || normalized.includes("الوان") || normalized.includes("مواصفات")) {
        return { questionType: "catalog_details", rawQuestion: message.text };
      }
      return { questionType: "general", rawQuestion: message.text };
    }
  }
  return { questionType: "none", rawQuestion: null };
}

/** استخلاص إشارة المنتج المقصود دون مطابقة قاعدة بيانات */
export function resolveIntendedProductHint(params: {
  text: string;
  recentMessages: Array<{ role: string; text: string }>;
}): IntendedProductReference {
  const normalizedText = normalizeEgyptianArabic(params.text);
  if (normalizedText.includes("الاول") || normalizedText.includes("الاولاني")) {
    return { resolution: "resolved", rawMention: "المنتج الأول", normalizedHint: "المنتج الأول المذكور في المحادثة" };
  }
  if (normalizedText.includes("التاني") || normalizedText.includes("الثاني")) {
    return { resolution: "resolved", rawMention: "المنتج الثاني", normalizedHint: "المنتج الثاني المذكور في المحادثة" };
  }
  if (normalizedText.includes("ده") || normalizedText.includes("دا") || normalizedText.includes("دي")) {
    for (let index = params.recentMessages.length - 1; index >= 0; index -= 1) {
      const message = params.recentMessages[index];
      if (message && message.role === "assistant" && message.text.length > 5) {
        return { resolution: "resolved", rawMention: "هذا المنتج", normalizedHint: message.text.slice(0, 60) };
      }
    }
  }
  const match = params.text.match(/(?:ساعة|كوتشي|حذاء|هيربراش|فرشاة|فستان|قميص|بنطلون|طقم|سيروم|كريم|عرض)\s+[\u0621-\u064A0-9A-Za-z\s]+/i);
  if (match?.[0]) {
    const rawMention = match[0].trim();
    return { resolution: "resolved", rawMention, normalizedHint: normalizeEgyptianArabic(rawMention) };
  }
  return { resolution: "unspecified", rawMention: null, normalizedHint: null };
}

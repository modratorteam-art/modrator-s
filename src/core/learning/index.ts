// Pure classification of manual-learning candidates (no AI, no writes). Nothing is applied without owner approval.
export type LearnSection = "product" | "variant" | "guidance" | "customer" | "order" | "general";
export type LearnKind = "new_info" | "update" | "missing_data" | "human_only";
export const LEARN_SECTIONS: { id: LearnSection; label: string }[] = [
  { id: "product", label: "بيانات المنتجات" },
  { id: "variant", label: "بيانات المتغيرات" },
  { id: "guidance", label: "بطاقات التوجيه" },
  { id: "customer", label: "بيانات العملاء" },
  { id: "order", label: "بيانات الطلبات" },
  { id: "general", label: "بيانات عامة" },
];
export const LEARN_KIND_LABELS: Record<LearnKind, string> = {
  new_info: "معلومة جديدة قابلة للإضافة", update: "معلومة موجودة تحتاج تحديث", missing_data: "بيانات ناقصة تحتاج استكمال", human_only: "تحتاج تدخل بشري فقط",
};

const has = (t: string, words: string[]) => words.some((w) => t.includes(w));
const VARIANT = ["مقاس", "مقاسات", "لون", "ألوان", "الوان", "سعة", "باقة", "حجم"];
const ORDER = ["طلبي", "الطلب", "أوردر", "اوردر", "شحنتي", "حجزي", "الحجز", "وصل", "توصيل طلب"];
const CUSTOMER = ["عنواني", "رقمي", "اسمي", "بياناتي", "حسابي"];
const GUIDANCE = ["ممكن تتعامل", "لو سمحت تكلم", "عايز اكلم", "اشتكي", "شكوى", "خصم", "استثناء"];
const HUMAN = ["شكرا", "شكراً", "تمام", "السلام عليكم", "اهلا", "أهلا", "ok", "👍"];

/** Product attributes the owner can keep as a form field; keyword → field label. */
const ATTRIBUTES: { words: string[]; label: string }[] = [
  { words: ["حجم"], label: "الحجم" }, { words: ["مقاس"], label: "المقاس" }, { words: ["لون", "ألوان", "الوان"], label: "اللون" },
  { words: ["خامة", "خامه", "قماش"], label: "الخامة" }, { words: ["وزن"], label: "الوزن" }, { words: ["أبعاد", "ابعاد"], label: "الأبعاد" },
  { words: ["طول"], label: "الطول" }, { words: ["عرض"], label: "العرض" }, { words: ["ضمان"], label: "الضمان" },
];
export function detectAttribute(question: string): string | null {
  const t = question.toLowerCase();
  return ATTRIBUTES.find((a) => has(t, a.words))?.label ?? null;
}

export function classifyCandidate(input: { question: string; itemId?: string | null; hasExisting?: boolean }): { section: LearnSection; kind: LearnKind; reason: string; attribute: string | null } {
  const t = input.question.trim().toLowerCase();
  const attribute = detectAttribute(t);
  if (!t || (!attribute && !input.itemId && t.length < 4) || (!attribute && t.length < 25 && has(t, HUMAN)))
    return { section: "general", kind: "human_only", reason: "رسالة بلا سؤال أو معلومة قابلة للتعلم", attribute: null };
  const kind: LearnKind = input.hasExisting ? "update" : input.itemId ? "missing_data" : "new_info";
  if (has(t, ORDER)) return { section: "order", kind, reason: "سؤال عن طلب أو حجز لم يجد له المحرك بيانات", attribute: null };
  if (has(t, CUSTOMER)) return { section: "customer", kind, reason: "معلومة تخص سجل العميل نفسه", attribute: null };
  // A known item + an attribute question is a product field, even for one-word questions like «حجمها».
  // A specific option ("هل في مقاس XL؟") is a variant; a bare attribute question («حجمها») is a product field.
  const asksOption = has(t, VARIANT) && t.split(/\s+/).length > 2;
  if (input.itemId && attribute && !asksOption) return { section: "product", kind, reason: `سؤال عن «${attribute}» للمنتج الحالي`, attribute };
  if (has(t, VARIANT)) return { section: "variant", kind, reason: "سؤال عن متغير (مقاس/لون/باقة) لم تتوفر بياناته", attribute };
  if (has(t, GUIDANCE)) return { section: "guidance", kind, reason: "موقف يحتاج قاعدة تصرف (بطاقة توجيه)", attribute: null };
  // Products hold product fields only; policies (return/exchange/shipping/payment) and anything else are general store data.
  return { section: "general", kind, reason: "سؤال عام لم يجد المحرك له مصدرًا", attribute };
}

/** Conflict merge options; never applied automatically. */
export type ConflictChoice = "replace" | "keep" | "merge";
export function resolveConflict(current: string, next: string, choice: ConflictChoice): string {
  if (choice === "keep") return current;
  if (choice === "replace") return next.trim();
  return current.includes(next.trim()) ? current : `${current.trim()}\n${next.trim()}`.trim();
}

/** AI-decided learning section, made safe: product needs an item, variant needs a variant; guidance → general (a card is created anyway). */
export function applySectionVerdict(raw: unknown, fallback: Exclude<LearnSection, "guidance">, has: { itemId: boolean; variantId: boolean }): Exclude<LearnSection, "guidance"> {
  const v = (raw && typeof raw === "object" ? (raw as { section?: unknown }).section : null) as string | null;
  let s: LearnSection = (["product", "variant", "customer", "order", "general", "guidance"] as string[]).includes(v ?? "") ? v as LearnSection : fallback;
  if (s === "guidance") s = "general";
  if (s === "variant" && !has.variantId) s = has.itemId ? "product" : "general";
  if (s === "product" && !has.itemId) s = "general";
  return s;
}

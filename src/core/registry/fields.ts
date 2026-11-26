// Pure rules for account-defined data fields (mirrors the validate_data_field trigger).
export type FieldScope = "item" | "variant" | "customer" | "order" | "guidance" | "offer" | "faq";

export const FIELD_TYPES = ["text", "long_text", "number", "money", "list", "boolean", "date"] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const FIELD_TYPE_LABELS: Record<FieldType, string> = { text: "نص قصير", long_text: "نص طويل", number: "رقم", money: "مبلغ", list: "قائمة (مفصولة بفواصل)", boolean: "نعم / لا", date: "تاريخ" };
export const FIELD_SCOPES: FieldScope[] = ["item", "variant", "customer", "order", "guidance", "offer", "faq"];
export const FIELD_SCOPE_LABELS: Record<FieldScope, string> = { item: "المنتج / الخدمة", variant: "المتغير / الباقة", customer: "العميل", order: "الطلب / الحجز", guidance: "بطاقة التوجيه", offer: "العرض", faq: "السؤال الشائع" };
/** Field keys are always generated (never typed) so two fields can never collide. */
export function generateFieldKey(rand: () => number = Math.random): string {
  let out = "f_";
  for (let i = 0; i < 10; i++) out += "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(rand() * 36)];
  return out;
}
const KEY_RE = /^[a-z][a-z0-9_]{1,40}$/;

export function validateFieldDef(d: { key: string; label: string; scope: string; data_type: string }): string | null {
  if (!(FIELD_SCOPES as string[]).includes(d.scope)) return "نطاق الخانة غير صالح";
  if (!(FIELD_TYPES as readonly string[]).includes(d.data_type)) return "نوع الخانة غير صالح";
  if (!KEY_RE.test(d.key)) return "المعرّف يجب أن يبدأ بحرف لاتيني صغير ويحتوي حروفًا صغيرة أو أرقامًا أو _ فقط";
  if (d.label.trim().length < 2) return "اسم الخانة مطلوب";
  return null;
}

export type NormResult = { ok: true; value: string } | { ok: false; error: string };
export function normalizeFieldValue(type: string, raw: string): NormResult {
  const v = raw.trim();
  if (!v) return { ok: false, error: "القيمة فارغة" };
  switch (type) {
    case "number": case "money": {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n)) return { ok: false, error: "أدخل رقمًا صحيحًا" };
      if (type === "money" && n < 0) return { ok: false, error: "المبلغ لا يكون سالبًا" };
      return { ok: true, value: String(n) };
    }
    case "boolean": {
      if (["true", "نعم", "yes", "1"].includes(v.toLowerCase())) return { ok: true, value: "true" };
      if (["false", "لا", "no", "0"].includes(v.toLowerCase())) return { ok: true, value: "false" };
      return { ok: false, error: "اختر نعم أو لا" };
    }
    case "date": return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? { ok: true, value: v } : { ok: false, error: "التاريخ بصيغة YYYY-MM-DD" };
    case "list": {
      const parts = v.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
      return parts.length ? { ok: true, value: parts.join(", ") } : { ok: false, error: "القائمة فارغة" };
    }
    default: return { ok: true, value: v };
  }
}

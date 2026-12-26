// Display helpers: Latin digits, Arabic labels.
export function fmtDate(v: string | null | undefined, withTime = true): string {
  if (!v) return "—";
  return new Date(v).toLocaleString("ar-EG-u-nu-latn", {
    year: "numeric",
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function fmtMoney(v: number | null | undefined, currency = "EGP"): string {
  if (v == null) return "—";
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v)} ${currency}`;
}

export const ITEM_STATUS: Record<string, string> = { draft: "مسودة", active: "نشط", archived: "مؤرشف" };
export const CONV_STATUS: Record<string, string> = { open: "مفتوحة", needs_human: "تحتاج تدخلًا", closed: "مغلقة" };
export const CHANNEL: Record<string, string> = { messenger: "Messenger", whatsapp: "WhatsApp", other: "أخرى" };
export const ORDER_STATUS: Record<string, string> = {
  pending: "جديد",
  cancelled: "ملغى",
  shipped: "تم الشحن",
  delivered: "تم التسليم",
  returned: "مرتجع",
  partially_delivered: "استلام جزئى",
  deferred: "مؤجل",
  confirmed: "مؤكد",
  review: "قيد المراجعة",
  partially_returned: "مرتجع جزئي",
  redispatch: "إعادة التشغيل",
};
export const BOOKING_STATUS: Record<string, string> = {
  pending: "قيد الانتظار", confirmed: "مؤكد", completed: "مكتمل", cancelled: "ملغي", no_show: "لم يحضر",
};
export const REVIEW_STATUS: Record<string, string> = {
  pending: "بانتظار المراجعة", approved: "معتمد", rejected: "مرفوض", edited: "معدّل ومعتمد",
};
export const RECORD_STATUS: Record<string, string> = { active: "نشط", archived: "مؤرشف" };

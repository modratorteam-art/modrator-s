// Database truth for order/booking records (pure, tested): the AI must never infer a record from memory or chat history.
import type { ConversationState } from "./stage7";

export const NO_RECORDS_NOTE = "لا توجد أي طلبات نشطة أو مسجلة لهذا العميل في قاعدة البيانات نهائياً";
export const HAS_RECORDS_NOTE = "الطلبات الموجودة هنا فقط هي المسجلة فعلياً في قاعدة البيانات";

/** Explicit status line so an empty list is read as a fact, not as missing data. */
export function recordsStatus(records: unknown[], latestOpen: unknown): string {
  return records.length === 0 && !latestOpen ? NO_RECORDS_NOTE : HAS_RECORDS_NOTE;
}

export const DELETED_ORDER_NOTE = "لا يوجد (تم حذف/إلغاء الطلب السابق)";

/** Conversation memory after the owner deletes an order: forget the order and anything still pending for it. */
export function clearDeletedOrder(state: Partial<ConversationState> | null | undefined): Partial<ConversationState> | null {
  if (!state || typeof state !== "object") return null;
  return {
    ...state,
    "آخر طلب طلبه العميل": DELETED_ORDER_NOTE,
    "حالة آخر إجراء": "ملغي",
    "المعلومات الناقصة المطلوبة من العميل": "لا يوجد",
    "إجراء قائم حاليًا للعميل": "لا يوجد",
  };
}

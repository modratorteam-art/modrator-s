// Order/booking status answers. Pure: reads only the recorded status passed in, never conversation history.
// Never performs or claims an action (cancel/refund/edit stay human-only).
import type { Source } from "./index";
import { CLOSED_ORDER_STATUSES } from '@/core/orders/lifecycle';

export const STATUS_INTENTS = ["order_status", "booking_status"];
const ACTION_INTENTS = ["cancel_order", "change_booking", "cancel_booking", "refund", "return", "exchange", "place_order", "confirm_order", "book_service"];

const norm = (t: string) => t.replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").toLowerCase();
/** Clear sign the customer means an order/booking that already exists (reference, "my order", "where is it", "didn't arrive"). */
export function mentionsExistingOperation(text: string): boolean {
  const t = norm(text);
  return /#\s*\d{3,}|\b\d{5,}\b/.test(t)
    || /(طلبي|طلبيتي|اوردري|الاوردر بتاعي|الطلب بتاعي|طلبت|حجزي|الحجز بتاعي|شحنتي|الشحنه بتاعتي|رقم الطلب|رقم الاوردر|رقم الحجز|رقم الشحنه|بوليصه|تتبع|track|order\s*#?\s*\d)/.test(t)
    || /(وصل|وصلت|هيوصل|هتوصل|هيجي|هتيجي|اتشحن|اتشحنت)\s*(فين|امتي|ايه)|(فين|امتي)\s*(الطلب|الاوردر|الشحنه|الحجز)|لسه\s*(موصلش|ماوصلش|موصلتش|موصلتش)|متاخر|اتاخر|حالة\s*(الطلب|الاوردر|الحجز)|حاله\s*(الطلب|الاوردر|الحجز)/.test(t);
}
/** Pre-order shipping question: delivery cost / coverage / time to a place, before any order exists. */
export function isShippingQuestion(text: string): boolean {
  const t = norm(text);
  return /(شحن|توصيل|دليفري|delivery|shipping|بتوصلوا|توصلوا|بتشحنوا|تشحنوا|بتوصل|بيوصل|بتبعتوا|بيوصلوا|توصلو|مصاريف الشحن|سعر الشحن)/.test(t);
}
/** Status path only for a real existing order/booking. With the message text, shipping questions and needs-only guesses
 *  without a clear sign of an existing order never enter it. */
export function isStatusInquiry(intent: string | null, needs: string[], text?: string): boolean {
  if (text !== undefined) {
    const existing = mentionsExistingOperation(text);
    if (isShippingQuestion(text) && !existing) return false;
    if (intent && STATUS_INTENTS.includes(intent)) return true;
    return existing && !!needs.length && needs.every((n) => n === "operation_status") && !(intent && ACTION_INTENTS.includes(intent));
  }
  if (intent && STATUS_INTENTS.includes(intent)) return true;
  return !!needs.length && needs.every((n) => n === "operation_status") && !(intent && ACTION_INTENTS.includes(intent));
}

export interface StatusRecord {
  id: string; workspace_id: string; system: string; customer_id: string | null; status: string;
  reference?: string | null; scheduled_at?: string | null; item_name?: string | null;
}
export interface StatusCustomer { id: string; workspace_id: string; system: string; status: string }
export interface StatusInput {
  system: "ecommerce" | "services"; workspaceId: string; conversationCustomerId: string | null;
  /** The conversation's channel handle is linked to this customer (or it is a test conversation). */
  identityVerified: boolean; customer: StatusCustomer | null; records: StatusRecord[]; message: string;
}
export type StatusAnswer = { action: "reply"; body: string; source: Source; recordId: string } | { action: "handoff"; reason: string };

const ORDER_LABELS: Record<string, string> = { pending: "قيد المراجعة", review: "قيد المراجعة", deferred: "مؤجل", confirmed: "مؤكد", shipped: "خرج للشحن", delivered: "مُسلَّم", returned: "مرتجع", cancelled: "ملغي", partially_returned: "مرتجع جزئي", partially_delivered: "تسليم جزئي" };
const BOOKING_LABELS: Record<string, string> = { pending: "قيد المراجعة", confirmed: "مؤكد", completed: "مكتمل", cancelled: "ملغي", no_show: "غياب عن الموعد" };
const FINAL = [...CLOSED_ORDER_STATUSES, "completed", "no_show"];

const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
const normRef = (s: string) => latin(s).toLowerCase().replace(/[^a-z0-9]/g, "");

export function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(d).replace(",", "");
}

export function answerStatusInquiry(i: StatusInput): StatusAnswer {
  const handoff = (reason: string): StatusAnswer => ({ action: "handoff", reason });
  const c = i.customer;
  if (!i.conversationCustomerId || !i.identityVerified || !c || c.id !== i.conversationCustomerId || c.workspace_id !== i.workspaceId || c.system !== i.system || c.status !== "active")
    return handoff("تعذر التحقق من هوية العميل وربطه بسجله");
  // Privacy: only this customer's records in this workspace+system are ever considered.
  const own = i.records.filter((r) => r.workspace_id === i.workspaceId && r.system === i.system && r.customer_id === c.id);
  const labels = i.system === "ecommerce" ? ORDER_LABELS : BOOKING_LABELS;
  const noun = i.system === "ecommerce" ? "طلب" : "حجز";
  if (!own.length) return handoff(`لا يوجد ${noun} مسجل لهذا العميل`);
  const msg = normRef(i.message);
  const mentioned = own.filter((r) => r.reference && normRef(r.reference).length >= 3 && msg.includes(normRef(r.reference)));
  let pick: StatusRecord[];
  if (mentioned.length) pick = mentioned;
  else if (/\d{3,}/.test(latin(i.message))) return handoff(`رقم ال${noun} المذكور غير موجود في سجل العميل`);
  else if (own.length === 1) pick = own;
  else {
    const open = own.filter((r) => !FINAL.includes(r.status));
    if (open.length !== 1) return handoff(`أكثر من ${noun} مسجل — يحتاج تحديد من موظف`);
    pick = open;
  }
  if (pick.length > 1) return handoff(new Set(pick.map((r) => r.status)).size > 1 ? "بيانات متعارضة لنفس المرجع" : `أكثر من ${noun} بنفس المرجع`);
  const r = pick[0];
  if (!r) return handoff("لا يوجد سجل محدد");
  const label = labels[r.status];
  if (!label) return handoff("حالة مسجلة غير معروفة");
  const when = r.scheduled_at ? formatWhen(r.scheduled_at) : "";
  const body = i.system === "ecommerce"
    ? `حالة طلبك${r.reference ? ` رقم ${r.reference}` : ""} المسجلة حاليًا عندنا: ${label}.`
    : `حالة حجزك${r.item_name ? ` لـ ${r.item_name}` : ""}${when ? ` بموعد ${when}` : ""} المسجلة حاليًا عندنا: ${label}.`;
  const source: Source = { id: `customer:${c.id}`, kind: "customer", title: `سجل ${noun}`,
    body: [r.reference ? `المرجع: ${r.reference}` : null, `الحالة المسجلة: ${r.status}`, r.item_name, when ? `الموعد: ${when}` : null].filter(Boolean).join("\n") };
  return { action: "reply", body, source, recordId: r.id };
}

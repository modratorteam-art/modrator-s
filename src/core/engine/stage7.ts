// Stage 7 — updating and saving the customer's conversation state (code). Pure: builds the exact 17-field state.
import { UNSET, type Stage1Result } from "./stage1";
import type { Stage5Result } from "./stage5";

/** The 17 mandatory state fields defined in Section 8 of the architecture specification. */
export const STAGE7_STATE_KEYS = [
  "آخر نية للعميل",
  "آخر منتج / خدمة كان يتحدث عنها العميل",
  "آخر طلب طلبه العميل",
  "نوع العميل",
  "نوع آخر طلب (جملة، قطاعي، وغيرها)",
  "بيانات العميل (اسم، رقم، عنوان، وغيرها)",
  "آخر حالة نفسية للعميل",
  "آخر اعتراض سجله العميل",
  "آخر إجراء قمنا به للعميل وانتهى",
  "إجراء قائم حاليًا للعميل",
  "آخر مشكلة أو شكوى سجلها العميل",
  "آخر رد تم الرد به على العميل",
  "آخر معلومة تم تأكيدها للعميل",
  "المعلومات الناقصة المطلوبة من العميل",
  "حالة آخر إجراء",
  "آخر اختيار أو ترشيح تم عرضه على العميل",
  "حالة المحادثة الحالية",
] as const;
export type Stage7Key = (typeof STAGE7_STATE_KEYS)[number];
export type ConversationState = Record<Stage7Key, string>;

const isSet = (v: string | null | undefined): v is string => {
  const s = (v ?? "").trim();
  return !!s && s !== UNSET && s !== "لا يوجد";
};

const keep = (next: string | null | undefined, prev: string | null | undefined): string =>
  isSet(next) ? next.trim() : isSet(prev) ? prev.trim() : UNSET;

function prevRecord(prev: unknown): Partial<Record<Stage7Key, string>> {
  if (!prev || typeof prev !== "object" || Array.isArray(prev)) return {};
  const out: Partial<Record<Stage7Key, string>> = {};
  for (const k of STAGE7_STATE_KEYS) {
    const v = (prev as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

function deriveConversationStatus(stage5: Stage5Result): string {
  if (stage5.next_step === "تصعيد") return "مصعّدة لموظف بشري";
  if (stage5.next_step === "استكمال") return "بانتظار استكمال بيانات من العميل";
  if (stage5.next_step === "إعادة محاولة") return "تحتاج إعادة محاولة";
  if (stage5.next_step === "تسليم") return "تم تنفيذ الإجراء وتسليم النتيجة";
  return "مفتوحة وقيد المتابعة";
}

/** Build the updated 17-field conversation state from Stage 1, Stage 5, Stage 6 and the previous saved state. */
export function buildConversationState(a: {
  stage1: Stage1Result;
  stage5: Stage5Result;
  finalReply: string;
  prevState?: unknown;
}): ConversationState {
  const e = a.stage1.elements;
  const p = prevRecord(a.prevState);
  const s5 = a.stage5;

  const actionRan = s5.path === "action" && isSet(s5.executed_action);
  const actionCompleted = actionRan && s5.execution_status === "نجح" && s5.confirmed;
  const lastCompletedAction = actionCompleted
    ? s5.executed_action
    : keep(null, p["آخر إجراء قمنا به للعميل وانتهى"]);

  const currentAction = actionCompleted
    ? "لا يوجد"
    : s5.path === "action" && (s5.execution_status === "متوقف" || s5.execution_status === "جزئي" || s5.execution_status === "فشل")
      ? keep(s5.executed_action !== "لا يوجد" ? s5.executed_action : e.requested_action, e.current_action)
      : keep(e.current_action, p["إجراء قائم حاليًا للعميل"]);

  const stage5Missing = Array.isArray(s5.resulting_data["missing_data"])
    ? (s5.resulting_data["missing_data"] as unknown[]).map(String).filter(Boolean).join("، ")
    : Array.isArray(s5.resulting_data["missing_slots"])
      ? (s5.resulting_data["missing_slots"] as unknown[]).map(String).filter(Boolean).join("، ")
      : Array.isArray(s5.resulting_data["المعلومات_المطلوبة"])
        ? (s5.resulting_data["المعلومات_المطلوبة"] as unknown[]).map(String).filter(Boolean).join("، ")
        : null;

  const lastActionStatus = s5.path === "action"
    ? `${s5.execution_status}${s5.failure_reason !== "لا يوجد" ? ` — ${s5.failure_reason}` : ""}`
    : keep(s5.execution_status, p["حالة آخر إجراء"]);

  const orderFromResult = s5.resulting_data["order"] && typeof s5.resulting_data["order"] === "object"
    ? String((s5.resulting_data["order"] as Record<string, unknown>)["reference"] ?? "")
    : null;

  return {
    "آخر نية للعميل": keep(e.intent, p["آخر نية للعميل"]),
    "آخر منتج / خدمة كان يتحدث عنها العميل": keep(e.product, p["آخر منتج / خدمة كان يتحدث عنها العميل"]),
    "آخر طلب طلبه العميل": keep(orderFromResult || e.order, p["آخر طلب طلبه العميل"]),
    "نوع العميل": keep(e.customer_type, p["نوع العميل"]),
    "نوع آخر طلب (جملة، قطاعي، وغيرها)": keep(e.order_type, p["نوع آخر طلب (جملة، قطاعي، وغيرها)"]),
    "بيانات العميل (اسم، رقم، عنوان، وغيرها)": keep(e.customer_data, p["بيانات العميل (اسم، رقم، عنوان، وغيرها)"]),
    "آخر حالة نفسية للعميل": keep(e.mood, p["آخر حالة نفسية للعميل"]),
    "آخر اعتراض سجله العميل": keep(e.objection, p["آخر اعتراض سجله العميل"]),
    "آخر إجراء قمنا به للعميل وانتهى": lastCompletedAction,
    "إجراء قائم حاليًا للعميل": currentAction,
    "آخر مشكلة أو شكوى سجلها العميل": keep(e.problem, p["آخر مشكلة أو شكوى سجلها العميل"]),
    "آخر رد تم الرد به على العميل": isSet(a.finalReply) ? a.finalReply.trim() : keep(null, p["آخر رد تم الرد به على العميل"]),
    "آخر معلومة تم تأكيدها للعميل": keep(actionCompleted ? s5.execution_result : e.last_confirmed, p["آخر معلومة تم تأكيدها للعميل"]),
    "المعلومات الناقصة المطلوبة من العميل": isSet(stage5Missing) ? stage5Missing : (actionCompleted ? "لا يوجد" : keep(e.missing_info, p["المعلومات الناقصة المطلوبة من العميل"])),
    "حالة آخر إجراء": lastActionStatus,
    "آخر اختيار أو ترشيح تم عرضه على العميل": keep(e.last_offered, p["آخر اختيار أو ترشيح تم عرضه على العميل"]),
    "حالة المحادثة الحالية": deriveConversationStatus(s5),
  };
}
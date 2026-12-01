// Pure rules for a customer changing or cancelling an order that is already saved.
// The bot never cancels by itself: shipped → courier will call; otherwise reason → offer → customer service.
import { z } from "zod";

export const MANAGE_EXTRACT = `العميل لديه طلب مسجل بالفعل. حدد ماذا يريد في رسالته الحالية بخصوص هذا الطلب، من كلام العميل فقط.
أعد JSON فقط: {"action":"none","quantity":null,"name":null,"phone":null,"region":null,"address":null,"reason":null}.
action: "edit" إذا طلب تغيير الكمية أو اسم المستلم أو الموبايل أو المحافظة أو العنوان (ضع القيم الجديدة فقط).
"cancel" إذا طلب إلغاء الطلب، أو أصر على الإلغاء، أو ذكر سبب الإلغاء ردًا على سؤال سبب الإلغاء، أو رفض العرض المقدم له.
"accept_offer" إذا وافق على العرض أو الخصم الذي قُدم له في الرسالة السابقة.
"keep" إذا قرر الاستمرار في الطلب وعدم إلغائه دون عرض.
"none" لأي شيء آخر (سؤال عن حالة الطلب أو منتج آخر...). reason: سبب الإلغاء إن ذكره. لا تخترع قيمًا.`;

export const manageSchema = z.object({
  action: z.enum(["none", "edit", "cancel", "keep", "accept_offer"]).catch("none"),
  quantity: z.coerce.number().int().min(1).max(1000).nullable().optional().catch(null),
  name: z.string().max(80).nullable().optional().catch(null), phone: z.string().max(30).nullable().optional().catch(null),
  region: z.string().max(160).nullable().optional().catch(null), address: z.string().max(600).nullable().optional().catch(null),
  reason: z.string().max(600).nullable().optional().catch(null),
});
export type ManageRequest = z.infer<typeof manageSchema>;
export const parseManage = (raw: unknown): ManageRequest => { const r = manageSchema.safeParse(raw); return r.success ? r.data : { action: "none" }; };

export const EDITABLE_STATUSES = ["pending", "review", "confirmed", "deferred"] as const;
export const isEditable = (status: string) => (EDITABLE_STATUSES as readonly string[]).includes(status);

export type CancelStep = "shipped" | "closed" | "ask_reason" | "offer" | "handover";
/** attempts = how many retention attempts were already made for this order. */
export function cancelStep(status: string, attempts: number): CancelStep {
  if (status === "shipped") return "shipped";
  if (!isEditable(status)) return "closed";
  if (attempts <= 0) return "ask_reason";
  if (attempts === 1) return "offer";
  return "handover";
}

export interface Offer { id: string; title: string; details: string; discount_percent: number | null }
export const SHIPPED_TEXT = (ref: string | null) => `طلبك${ref ? ` رقم ${ref}` : ""} اتشحن بالفعل وهو دلوقتي مع شركة الشحن، والمندوب هيكلم حضرتك.`;
export const CLOSED_TEXT = "الطلب ده مقفول بالفعل؛ هحوّلك لحد من خدمة العملاء يتابع معاك.";
export const ASK_REASON = "قبل ما نلغي الطلب، ممكن أعرف سبب الإلغاء؟ يمكن نقدر نساعدك.";
export const ASK_EDIT = "تمام، تحب تعدّل إيه في الطلب؟ الكمية ولا اسم المستلم ولا رقم الموبايل ولا العنوان؟";
export const HANDOVER_CANCEL = "تمام، هخلي حد من خدمة العملاء يكلمك علشان يتمم معاك عملية الإلغاء.";
export const KEEP_TEXT = "تمام، طلبك مستمر زي ما هو.";
export function roundOfferAmount(amount: number) {
  return Math.max(5, Math.round(amount / 5) * 5);
}
export function offerText(offer: Offer | null, subtotal = 0) {
  if (!offer) return "طيب ممكن بدل الإلغاء نعدّل لك الطلب (الكمية أو العنوان مثلًا)؟ ولو لسه حابب تلغي قولي.";
  const amount = offer.discount_percent && subtotal > 0
    ? roundOfferAmount(subtotal * offer.discount_percent / 100)
    : null;
  const discount = amount ? `هنخصم ${amount} جنيه من قيمة المنتجات في طلبك` : "عندنا خصم خاص على طلبك";
  return `عندنا عرض خاص ليك: ${discount}.\nتحب نكمّل طلبك بالعرض ده؟`;
}
export interface SavedOrder { reference: string | null; subtotal: number; shipping_amount: number; discount_amount?: number | null; total: number; recipient_name: string | null; phone: string | null; shipping_city: string | null; shipping_address: string | null }
export function savedOrderText(header: string, o: SavedOrder, item: string, quantity: number) {
  const disc = Number(o.discount_amount ?? 0);
  return `${header}\n${item}\nالعدد: ${quantity}\nالمنتجات: ${o.subtotal} ج.م\nالشحن: ${o.shipping_amount} ج.م${disc > 0 ? `\nالخصم: ${disc} ج.م` : ""}\nالإجمالي: ${o.total} ج.م\nالمستلم: ${o.recipient_name}\nالموبايل: ${o.phone}\nالعنوان: ${o.shipping_city} — ${o.shipping_address}`;
}
/** Totals the DB computes in manage_runtime_order; mirrored here for the sandbox. */
export function managedAmounts(unit: number, quantity: number, shipping: number, discountPercent: number | null) {
  const subtotal = Math.round(unit * quantity * 100) / 100;
  const discount = Math.round(subtotal * (discountPercent ?? 0)) / 100;
  return { subtotal, shipping_amount: shipping, discount_amount: discount, total: Math.round((subtotal + shipping - discount) * 100) / 100 };
}
export const RPC_ERRORS: Record<string, string> = {
  "insufficient stock": "الكمية المطلوبة أكبر من المتاح حاليًا؛ ممكن تختار كمية أقل؟",
  "invalid phone": "رقم الموبايل غير صحيح؛ ابعت رقم مصري يبدأ بـ 01 ومكوّن من 11 رقم.",
  "invalid quantity": "عدد القطع غير صحيح؛ ابعت رقم من 1 لـ 1000.",
  "invalid address": "ابعت العنوان بالتفصيل.", "invalid name": "ابعت اسم المستلم كامل.",
  "shipping unavailable": "سعر الشحن للمنطقة دي مش مسجل؛ هحوّلك للفريق لتأكيده.", "offer unavailable": "العرض ده لم يعد متاحًا؛ هحوّلك لحد من خدمة العملاء.",
};

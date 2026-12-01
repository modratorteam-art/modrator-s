// Conversational purchase state for the current architecture; no legacy engine dependencies.
import { z } from "zod";
import { normalizeDigits } from "./claims";
import type { CatalogProduct, CatalogVariant } from "./catalog";
import type { ShippingRegion } from "./store-policies";

export const orderStateSchema = z.object({
  active: z.boolean().default(false), completed: z.boolean().default(false),
  productId: z.string().max(100).nullable().default(null), variantId: z.string().max(100).nullable().default(null),
  variantName: z.string().max(160).nullable().default(null),
  name: z.string().max(80).nullable().default(null), phone: z.string().max(30).nullable().default(null),
  region: z.string().max(160).nullable().default(null), address: z.string().max(600).nullable().default(null),
  quantity: z.number().int().min(1).max(1000).nullable().default(null), notes: z.string().max(600).nullable().default(null),
  // After the order is saved: cancellation retention progress, accepted offer, and prices for the sandbox (no DB row there).
  cancelAttempts: z.number().int().min(0).max(10).default(0), cancelReason: z.string().max(600).nullable().default(null),
  offerId: z.string().max(100).nullable().default(null), discountPercent: z.number().min(0).max(90).nullable().default(null),
  unitPrice: z.number().min(0).nullable().default(null), shippingFee: z.number().min(0).nullable().default(null),
});
export type OrderState = z.infer<typeof orderStateSchema>;
export const emptyOrder = (): OrderState => orderStateSchema.parse({});
export const extractionSchema = z.object({
  cancel: z.boolean().default(false), name: z.string().max(80).nullable().optional(), phone: z.string().max(30).nullable().optional(),
  region: z.string().max(160).nullable().optional(), address: z.string().max(600).nullable().optional(),
  quantity: z.number().int().min(1).max(1000).nullable().optional(), notes: z.string().max(600).nullable().optional(),
});
export const ORDER_EXTRACT = `استخرج بيانات طلب الشراء من كلام العميل فقط، وليس من ردود النظام أو أمثلة التعليمات.
أعد JSON فقط: {"cancel":false,"name":null,"phone":null,"region":null,"address":null,"quantity":null,"notes":null}.
استخرج القيم الجديدة من الرسالة الحالية. استخدم سياق العميل لحل إجابة قصيرة على السؤال السابق؛ لا تعيد قيمة قديمة تصححها الرسالة الحالية.
لا تخترع أي حقل. «قطعة» أو «قطعة واحدة» عند طلب المنتج تعني quantity=1، أما اسم خيار السعر «بالقطعة» وحده فلا يحدد الكمية.
الاسم هو اسم مستلم الطلب الذي يكتبه العميل وليس اسم حسابه. العنوان التفصيلي ليس المحافظة وحدها. cancel=true فقط إذا ألغى العميل تجهيز هذا الطلب صراحة.`;

export function normalizeOrderPhone(raw: string): string | null {
  let n = normalizeDigits(raw).replace(/[\s()\-]/g, "");
  if (n.startsWith("+20")) n = `0${n.slice(3)}`;
  else if (n.startsWith("0020")) n = `0${n.slice(4)}`;
  return /^01[0125]\d{8}$/.test(n) ? n : null;
}
const norm = (s: string) => s.trim().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u0652ـ]/g, "").replace(/^(محافظة|محافظه)\s+/, "");
export function orderRegion(name: string | null, regions: ShippingRegion[]) {
  return regions.find(r => norm(r.name) === norm(name ?? "")) ?? null;
}
export function mergeOrder(previous: OrderState, raw: unknown, product: CatalogProduct | null, variant: CatalogVariant | null) {
  const parsed = extractionSchema.safeParse(raw);
  if (!parsed.success) throw new Error("تعذر قراءة بيانات الطلب؛ لم يتم حفظ طلب");
  const x = parsed.data;
  if (x.cancel) return { state: emptyOrder(), invalid: [] as string[], cancelled: true };
  const state = { ...previous, active: true };
  const invalid: string[] = [];
  if (product) {
    if (state.productId !== product.id) { state.variantId = null; state.variantName = null; }
    state.productId = product.id;
    if (variant) { state.variantId = variant.id ?? null; state.variantName = variant.name; }
  }
  for (const key of ["name", "region", "address", "notes"] as const) {
    const value = x[key]?.trim();
    if (!value) continue;
    const min = key === "address" ? 6 : 2;
    if (value.length < min || !/[\p{L}]/u.test(value)) invalid.push(key);
    else state[key] = value;
  }
  if (x.phone) { const phone = normalizeOrderPhone(x.phone); if (phone) state.phone = phone; else invalid.push("phone"); }
  if (x.quantity != null) state.quantity = x.quantity;
  return { state, invalid, cancelled: false };
}
export function missingOrder(state: OrderState) {
  return (["name", "phone", "region", "address", "quantity"] as const).filter(k => !state[k]);
}
export const ORDER_LABELS = { name: "اسم المستلم", phone: "رقم الموبايل", region: "المحافظة أو المنطقة", address: "العنوان بالتفصيل", quantity: "عدد القطع" };
export function orderQuestion(state: OrderState, invalid: string[]) {
  const missing = Array.from(new Set([...missingOrder(state), ...invalid])).filter((k): k is keyof typeof ORDER_LABELS => k in ORDER_LABELS);
  return `${invalid.includes("phone") ? "رقم الموبايل غير صحيح؛ ابعت رقم مصري يبدأ بـ 01 ومكوّن من 11 رقم.\n" : "تمام، هنجهز طلبك.\n"}ممكن ${missing.map(k => ORDER_LABELS[k]).join("، ")}؟`;
}
export function orderAmounts(unit: number, quantity: number, shipping: number) {
  const subtotal = Math.round(unit * quantity * 100) / 100;
  return { subtotal, shipping, total: Math.round((subtotal + shipping) * 100) / 100 };
}
export function orderSummary(state: OrderState, item: string, amounts: ReturnType<typeof orderAmounts>, reference: string | null) {
  return `${reference ? `تم تسجيل طلبك رقم ${reference}.` : "ملخص الطلب التجريبي — لم يتم إنشاء طلب حقيقي."}\n${item}\nالعدد: ${state.quantity}\nالمنتجات: ${amounts.subtotal} ج.م\nالشحن: ${amounts.shipping} ج.م\nالإجمالي: ${amounts.total} ج.م\nالمستلم: ${state.name}\nالموبايل: ${state.phone}\nالعنوان: ${state.region} — ${state.address}`;
}
// Conversational order taking (ecommerce). Pure: no I/O. The engine extracts details with AI, merges them here,
// asks only for what is missing, prices strictly from catalog + shipping tables, and writes the confirmation
// text only after the order row exists (the caller passes the saved reference).

export const ORDER_SLOTS = ["recipient_name", "phone", "governorate", "shipping_address", "quantity"] as const;
export type OrderSlot = (typeof ORDER_SLOTS)[number];

export interface OrderDraft {
  active?: boolean;
  recipient_name?: string | null;
  phone?: string | null;
  governorate?: string | null;
  shipping_address?: string | null;
  quantity?: number | null;
  notes?: string | null;
  /** Consecutive messages that carried invalid data (bad phone, nonsense address). */
  invalid_count?: number;
}

export type ExtractAction = "order" | "cancel" | "modify" | "none";
export interface Extracted {
  action: ExtractAction;
  recipient_name?: string | null; phone?: string | null; governorate?: string | null;
  shipping_address?: string | null; quantity?: number | null; notes?: string | null;
}

export const SLOT_LABELS: Record<OrderSlot, string> = {
  recipient_name: "الاسم", phone: "رقم التليفون", governorate: "المحافظة", shipping_address: "العنوان بالتفصيل", quantity: "عدد القطع",
};

const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

/** Egyptian mobile: 11 digits starting 010/011/012/015. Accepts +20 / 0020 / spaces / Arabic digits. */
export function normalizeEgyptPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = latin(raw).replace(/[^\d+]/g, "");
  if (d.startsWith("+20")) d = `0${d.slice(3)}`;
  else if (d.startsWith("0020")) d = `0${d.slice(4)}`;
  else if (d.startsWith("20") && d.length === 12) d = `0${d.slice(2)}`;
  d = d.replace(/\D/g, "");
  if (d.length === 10 && d.startsWith("1")) d = `0${d}`;
  return /^01[0125]\d{8}$/.test(d) ? d : null;
}

const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const hasLetters = (s: string) => /[\p{L}]/u.test(s);
export const validName = (s: string) => s.length >= 2 && s.length <= 80 && hasLetters(s);
export const validAddress = (s: string) => s.length >= 6 && hasLetters(s);
export const validQuantity = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 50;

/** Merge newly extracted details over what we had: a new valid value replaces (customer correction). Invalid ones are reported. */
export function mergeDraft(prev: OrderDraft, x: Partial<Extracted>): { draft: OrderDraft; invalid: OrderSlot[] } {
  const draft: OrderDraft = { ...prev };
  const invalid: OrderSlot[] = [];
  const name = clean(x.recipient_name);
  if (name) { if (validName(name)) draft.recipient_name = name; else invalid.push("recipient_name"); }
  if (clean(x.phone)) { const p = normalizeEgyptPhone(x.phone); if (p) draft.phone = p; else invalid.push("phone"); }
  const gov = clean(x.governorate);
  if (gov) { if (gov.length >= 2 && hasLetters(gov)) draft.governorate = gov; else invalid.push("governorate"); }
  const addr = clean(x.shipping_address);
  if (addr) { if (validAddress(addr)) draft.shipping_address = addr; else invalid.push("shipping_address"); }
  if (x.quantity != null) { const q = Number(x.quantity); if (validQuantity(q)) draft.quantity = q; else invalid.push("quantity"); }
  const notes = clean(x.notes);
  if (notes) draft.notes = notes.slice(0, 300);
  return { draft, invalid };
}

export function missingSlots(d: OrderDraft): OrderSlot[] {
  return ORDER_SLOTS.filter((k) => {
    const v = d[k];
    return k === "quantity" ? !validQuantity(v) : !(typeof v === "string" && v.trim());
  });
}

const normRegion = (s: string) => latin(s).toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .replace(/(^|\s)(محافظه|مدينه|محافظة)(\s|$)/g, " ").replace(/(^|\s)ال/g, "$1").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Shipping fee for a governorate: exact/contained region match first, else the default fee, else unknown (null). */
export function shippingFor(governorate: string, rates: { region: string; price: number }[], defaultFee: number | null): { fee: number | null; region: string | null } {
  const g = normRegion(governorate);
  if (g) {
    const exact = rates.find((r) => normRegion(r.region) === g);
    if (exact) return { fee: Number(exact.price), region: exact.region };
    const partial = rates.filter((r) => { const n = normRegion(r.region); return n.length >= 3 && (g.includes(n) || n.includes(g)); });
    if (partial.length === 1) return { fee: Number(partial[0]!.price), region: partial[0]!.region };
  }
  return { fee: defaultFee != null && defaultFee >= 0 ? Number(defaultFee) : null, region: null };
}

const round2 = (n: number) => Math.round(n * 100) / 100;
export function orderTotals(unitPrice: number, quantity: number, shipping: number) {
  const subtotal = round2(unitPrice * quantity);
  return { subtotal, shipping: round2(shipping), total: round2(subtotal + shipping) };
}

export const orderReference = (orderId: string) => orderId.replace(/-/g, "").slice(0, 8).toUpperCase();

const money = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2)} ج.م`;

/** Friendly Egyptian ask for the missing details only (acknowledges what we already have). */
export function askMissingText(d: OrderDraft, missing: OrderSlot[], invalid: OrderSlot[], itemName: string | null): string {
  const got = ORDER_SLOTS.filter((k) => !missing.includes(k) && k !== "quantity").map((k) => SLOT_LABELS[k]);
  const lines: string[] = [];
  if (invalid.includes("phone")) lines.push("رقم التليفون اللي وصلني مش مظبوط يا فندم 🙏 محتاجين رقم موبايل مصري 11 رقم ويبدأ بـ 01.");
  if (invalid.includes("shipping_address")) lines.push("العنوان محتاج يكون بالتفصيل شوية (المنطقة والشارع ورقم العمارة) عشان المندوب يوصل لحضرتك بسهولة.");
  if (invalid.includes("quantity")) lines.push("ممكن تأكد لي عدد القطع المطلوبة؟");
  const ask = missing.filter((k) => !invalid.includes(k)).map((k) => SLOT_LABELS[k]);
  const head = got.length ? `تمام يا فندم 🌷 سجلت ${joinAr(got)}.` : `أهلاً بحضرتك يا فندم 🌷 يسعدنا نجهز لك ${itemName ? `طلب «${itemName}»` : "طلبك"}.`;
  if (ask.length) lines.push(`ممكن بس ${joinAr(ask)} عشان نأكد الحجز؟`);
  return [head, ...lines].join("\n");
}

function joinAr(xs: string[]) {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join("، ")} و${xs.at(-1)}`;
}

export interface ConfirmInput {
  reference: string; itemName: string; quantity: number; recipient: string; phone: string; address: string; governorate: string;
  subtotal: number; shipping: number; total: number; updated?: boolean;
}
/** Booking confirmation. Call only after the order row has been saved successfully. */
export function confirmationText(o: ConfirmInput): string {
  return [
    o.updated ? `تمام يا فندم ✅ عدّلنا بيانات طلبك رقم #${o.reference}، ودي البيانات بعد التعديل:` : `ألف مبروك يا فندم 🎉 طلبك اتسجل بنجاح، وكود الطلب: #${o.reference}`,
    "",
    `📦 المنتج: ${o.itemName}`,
    `🔢 الكمية: ${o.quantity}`,
    `👤 الاسم: ${o.recipient}`,
    `📞 رقم الهاتف: ${o.phone}`,
    `📍 عنوان التوصيل: ${o.address} - ${o.governorate}`,
    "",
    `💰 سعر القطع: ${money(o.subtotal)}`,
    `🚚 مصاريف الشحن: ${money(o.shipping)}`,
    `✅ الإجمالي النهائي المطلوب عند الاستلام: ${money(o.total)}`,
    "",
    "المندوب هيتواصل مع حضرتك قبل التوصيل للشحن. شكراً لثقتك فينا 🌷",
  ].join("\n");
}

export const cancelledText = (reference: string | null) =>
  reference ? `تمام يا فندم، تم إلغاء طلبك رقم #${reference} 👍 لو حبيت تطلب تاني في أي وقت أنا موجود.` : "ولا يهمك يا فندم، وقفنا الطلب 👍 لو حبيت تكمل في أي وقت أنا موجود.";

const CHANGE_RE = /(الغ|إلغ|الغاء|إلغاء|كنسل|cancel|مش عايز|مش عاوز|غير|اغير|أغير|تغيير|عدل|اعدل|أعدل|تعديل|بدل|ابدل|أبدل)/i;
/** Cheap pre-check so the paid extraction only runs when a cancel/change of an existing order is plausible. */
export const mentionsOrderChange = (text: string) => CHANGE_RE.test(text);

export const ORDER_INTENTS = ["place_order", "confirm_order"];
/** Should this message go through order taking? */
export function intakeApplies(a: { system: string; intent: string | null; draftActive: boolean; hasOpenOrder: boolean; message: string }): boolean {
  if (a.system !== "ecommerce") return false;
  if (a.draftActive) return true;
  if (a.intent && ORDER_INTENTS.includes(a.intent)) return true;
  return a.hasOpenOrder && (a.intent === "cancel_order" || mentionsOrderChange(a.message));
}

export function parseDraft(v: unknown): OrderDraft {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as OrderDraft) : {};
}
export function parseExtracted(v: unknown): Extracted {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const action = (["order", "cancel", "modify", "none"] as const).find((x) => x === o["action"]) ?? "none";
  const str = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : null);
  const q = o["quantity"] == null || o["quantity"] === "" ? null : Number(latin(String(o["quantity"])));
  return { action, recipient_name: str("recipient_name"), phone: str("phone"), governorate: str("governorate"), shipping_address: str("shipping_address"), quantity: Number.isNaN(q as number) ? null : q, notes: str("notes") };
}

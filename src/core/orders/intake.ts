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
  /** Optional backup number ("رقم بديل"). */
  alt_phone?: string | null;
  /** Chosen price option (e.g. «بالقطعة» / «جملة») when the item has several prices. */
  variant_id?: string | null;
  variant_name?: string | null;
  /** Delivery fee the AI quoted from a guidance card, kept once verified against that card's text. */
  card_shipping?: { fee: number; card_id: string } | null;
  /** Consecutive messages that carried invalid data (bad phone, nonsense address). */
  invalid_count?: number;
}

export type ExtractAction = "order" | "confirm" | "cancel" | "modify" | "none";
/** The structured order the AI hands to the system. The system validates every field before using it. */
export interface Extracted {
  action: ExtractAction;
  recipient_name?: string | null; phone?: string | null; alt_phone?: string | null; governorate?: string | null;
  shipping_address?: string | null; quantity?: number | null; notes?: string | null;
  /** Exact name of the item's price option the customer wants. */
  variant?: string | null;
  /** Delivery fee as written in a guidance card that applies to this order, plus that card's id. */
  shipping_fee?: number | null; shipping_card_id?: string | null;
  /** AI-written message sent to the customer only after the action succeeded. */
  customer_message?: string | null;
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
export const validQuantity = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 1000;

/** Merge newly extracted details over what we had: a new valid value replaces (customer correction). Invalid ones are reported. */
export function mergeDraft(prev: OrderDraft, x: Partial<Extracted>): { draft: OrderDraft; invalid: OrderSlot[] } {
  const draft: OrderDraft = { ...prev };
  const invalid: OrderSlot[] = [];
  const name = clean(x.recipient_name);
  if (name) { if (validName(name)) draft.recipient_name = name; else invalid.push("recipient_name"); }
  if (clean(x.phone)) { const p = normalizeEgyptPhone(x.phone); if (p) draft.phone = p; else invalid.push("phone"); }
  if (clean(x.alt_phone)) { const p = normalizeEgyptPhone(x.alt_phone); if (p && p !== draft.phone) draft.alt_phone = p; }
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

const normText = (s: string) => latin(s).toLowerCase()
  .replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .replace(/(^|\s)(محافظه|مدينه|محافظة)(\s|$)/g, " ").replace(/(^|\s)ال/g, "$1").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Shipping fee for a governorate: exact/contained region match first, else the default fee, else unknown (null). */
export function shippingFor(governorate: string, rates: { region: string; price: number }[], defaultFee: number | null): { fee: number | null; region: string | null } {
  const g = normText(governorate);
  if (g) {
    const exact = rates.find((r) => normText(r.region) === g);
    if (exact) return { fee: Number(exact.price), region: exact.region };
    const partial = rates.filter((r) => { const n = normText(r.region); return n.length >= 3 && (g.includes(n) || n.includes(g)); });
    if (partial.length === 1) return { fee: Number(partial[0]!.price), region: partial[0]!.region };
  }
  return { fee: defaultFee != null && defaultFee >= 0 ? Number(defaultFee) : null, region: null };
}

/** Shipping: a region row in the shipping table wins; else the fee a guidance card states; else the default fee; else unknown. */
export function resolveShipping(governorate: string, rates: { region: string; price: number }[], cardFee: number | null, defaultFee: number | null):
  { fee: number | null; region: string | null; source: "rate" | "card" | "default" | null } {
  const r = shippingFor(governorate, rates, null);
  if (r.fee != null) return { ...r, source: "rate" };
  if (cardFee != null && cardFee >= 0) return { fee: cardFee, region: null, source: "card" };
  if (defaultFee != null && defaultFee >= 0) return { fee: Number(defaultFee), region: null, source: "default" };
  return { fee: null, region: null, source: null };
}

/** Accept the AI's quoted delivery fee only if that exact number is written in the cited card (never a guessed price). */
export function feeFromCard(fee: number | null | undefined, cardId: string | null | undefined, cards: { id: string; description: string }[]): number | null {
  if (fee == null || !Number.isFinite(fee) || fee < 0 || !cardId) return null;
  const card = cards.find((c) => c.id === cardId);
  if (!card) return null;
  const nums = (latin(card.description).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return nums.includes(Number(fee)) ? Number(fee) : null;
}

// ---------- Price options (wholesale / retail …) ----------
export interface PriceOption { id: string; name: string; price: number | null }
export type OptionPick = { kind: "none" } | { kind: "picked"; option: PriceOption & { price: number } } | { kind: "ask"; options: (PriceOption & { price: number })[] };
const RETAIL = /(قطاع|قطعه|بالقطعه|فردي|مفرد|تجزئه|retail)/;
const WHOLESALE = /(جمله|wholesale)/;
/** Which of the item's priced options applies: the one the customer asked for, the one chosen earlier, the only one, else ask. */
export function pickOption(options: PriceOption[], wanted: string | null | undefined, currentId: string | null | undefined): OptionPick {
  const priced = options.filter((o): o is PriceOption & { price: number } => o.price != null && Number.isFinite(Number(o.price)) && Number(o.price) >= 0)
    .map((o) => ({ ...o, price: Number(o.price) }));
  if (!priced.length) return { kind: "none" };
  const w = normText(clean(wanted));
  if (w) {
    const exact = priced.find((o) => normText(o.name) === w);
    if (exact) return { kind: "picked", option: exact };
    const contains = priced.filter((o) => { const n = normText(o.name); return n.length >= 2 && (w.includes(n) || n.includes(w)); });
    if (contains.length === 1) return { kind: "picked", option: contains[0]! };
    for (const re of [RETAIL, WHOLESALE]) {
      if (!re.test(w)) continue;
      const hit = priced.filter((o) => re.test(normText(o.name)));
      if (hit.length === 1) return { kind: "picked", option: hit[0]! };
    }
  }
  const cur = currentId ? priced.find((o) => o.id === currentId) : undefined;
  if (cur) return { kind: "picked", option: cur };
  if (priced.length === 1) return { kind: "picked", option: priced[0]! };
  return { kind: "ask", options: priced };
}

export function askOptionText(options: { name: string; price: number }[], itemName: string): string {
  return [`حضرتك تحب تطلب «${itemName}» بأنهي سعر؟`, ...options.map((o) => `• ${o.name}: ${money(o.price)}`)].join("\n");
}

const CONFIRM_RE = /(^|\s)(تمام|تمم|ماشي|موافق|اوك|اوكي|ok|okay|اكد|أكد|اكده|أكده|مفيش|لا شكرا|كده|كدا|يلا|بسم الله|حلو)(\s|$|[.!؟?،])/i;
/** Fallback when the AI misses it: a short agreement ("كدا تمام", "مفيش") while a complete order waits. Never a cancel/change. */
export const looksLikeConfirmation = (text: string) => text.length <= 80 && CONFIRM_RE.test(text.replace(/[^\p{L}\p{N}\s.!؟?،]/gu, " ")) && !mentionsOrderChange(text.replace(/مفيش|لا شكرا/g, ""));

const round2 = (n: number) => Math.round(n * 100) / 100;
export function orderTotals(unitPrice: number, quantity: number, shipping: number) {
  const subtotal = round2(unitPrice * quantity);
  return { subtotal, shipping: round2(shipping), total: round2(subtotal + shipping) };
}

export const orderReference = (orderId: string) => orderId.replace(/-/g, "").slice(0, 8).toUpperCase();

function money(n: number) { return `${Number.isInteger(n) ? n : n.toFixed(2)} ج.م`; }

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
  option?: string | null; unitPrice?: number | null; altPhone?: string | null; notes?: string | null;
}
/** Booking confirmation. Call only after the order row has been saved successfully. */
export function confirmationText(o: ConfirmInput): string {
  return [
    o.updated ? `تمام يا فندم ✅ عدّلنا بيانات طلبك رقم #${o.reference}، ودي البيانات بعد التعديل:` : `ألف مبروك يا فندم 🎉 طلبك اتسجل بنجاح، وكود الطلب: #${o.reference}`,
    "",
    `📦 المنتج: ${o.itemName}${o.option ? ` (${o.option})` : ""}`,
    `🔢 الكمية: ${o.quantity}`,
    `👤 الاسم: ${o.recipient}`,
    `📞 رقم الهاتف: ${o.phone}`,
    ...(o.altPhone ? [`📞 رقم بديل: ${o.altPhone}`] : []),
    `📍 عنوان التوصيل: ${o.address} - ${o.governorate}`,
    ...(o.notes ? [`📝 ملاحظات: ${o.notes}`] : []),
    "",
    ...(o.unitPrice != null ? [`💵 سعر القطعة: ${money(o.unitPrice)}`] : []),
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
export function intakeApplies(a: { system: string; intent: string | null; draftActive: boolean; hasOpenOrder: boolean; hasShippedOrder?: boolean; message: string }): boolean {
  if (a.system !== "ecommerce") return false;
  if (a.draftActive) return true;
  if (a.intent && ORDER_INTENTS.includes(a.intent)) return true;
  // A shipped order still routes here so the customer is told plainly it can no longer be changed.
  return (a.hasOpenOrder || !!a.hasShippedOrder) && (a.intent === "cancel_order" || mentionsOrderChange(a.message));
}

/** Customers may change their own order only until it leaves for shipping. */
export const CUSTOMER_EDITABLE_STATUSES = ["pending", "confirmed"] as const;
export const customerCanEdit = (status: string) => (CUSTOMER_EDITABLE_STATUSES as readonly string[]).includes(status);

/** Fixed reply when a customer asks to change an order that has already shipped (nothing is changed). */
export function shippedLockedText(reference: string | null): string {
  return `طلبك${reference ? ` رقم #${reference}` : ""} اتشحن بالفعل يا فندم 🚚، فللأسف مش هنقدر نعدّل عليه دلوقتي. لو محتاج أي مساعدة تانية بخصوص الطلب ابعتلنا.`;
}

export function parseDraft(v: unknown): OrderDraft {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as OrderDraft) : {};
}
export function parseExtracted(v: unknown): Extracted {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const action = (["order", "confirm", "cancel", "modify", "none"] as const).find((x) => x === o["action"]) ?? "none";
  const str = (k: string) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim() : null);
  const q = o["quantity"] == null || o["quantity"] === "" ? null : Number(latin(String(o["quantity"])));
  const fee = o["shipping_fee"] == null || o["shipping_fee"] === "" ? null : Number(latin(String(o["shipping_fee"])).replace(/[^\d.]/g, ""));
  return {
    action, recipient_name: str("recipient_name"), phone: str("phone"), alt_phone: str("alt_phone"), governorate: str("governorate"), shipping_address: str("shipping_address"),
    quantity: Number.isNaN(q as number) ? null : q, notes: str("notes"), variant: str("variant"),
    shipping_fee: fee == null || Number.isNaN(fee) ? null : fee, shipping_card_id: str("shipping_card_id"),
    customer_message: str("customer_message")?.slice(0, 2000) ?? null,
  };
}

/** The AI's post-action message with the saved facts filled in (technical substitution only; wording stays the AI's).
 * Null when the AI wrote none, so the caller keeps the existing confirmation text. */
export function actionMessage(ai: string | null | undefined, facts: { reference: string | null; summary: string }): string | null {
  const t = ai?.trim();
  if (!t) return null;
  return t.replace(/\{\{\s*summary\s*\}\}/g, facts.summary).replace(/\{\{\s*reference\s*\}\}/g, facts.reference ?? "").trim();
}

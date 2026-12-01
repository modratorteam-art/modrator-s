// Pure catalog/pricing rules for the runtime: AI product matching is validated here, and the pricing tree
// (C03 direct price → C09 chosen variant → C08 ask which variant → K11 hand to a human) is decided in code.

export interface CatalogVariant { id?: string; name: string; price: number | null; stock: number | null; image?: string | null }
export interface CatalogProduct { id: string; name: string; price: number | null; variants: CatalogVariant[]; images?: string[] }

/** Fixed C15 instruction: the AI only maps the customer's words onto real catalog ids, never invents one. */
export const C15_INSTRUCTIONS = `أنت تطابق كلام العميل (قد يكون بالعامية أو به أخطاء إملائية) مع منتج من القائمة المعطاة فقط.
أعد JSON فقط: {"productId":"<id من القائمة>"|null,"variant":"<اسم المتغير كما في القائمة>"|null}.
اقرأ رسالة العميل الحالية مع سياق آخر 10 رسائل من العميل وردود النظام.
إذا كان العميل يجيب على سؤال سابق من النظام عن خيارات منتج محدد، اعتمد productId لهذا المنتج حتى لو لم يكرر العميل اسمه.
اختر variant إن ذكره العميل في رسالته الحالية أو في سياق المحادثة السابق لنفس المنتج (مثل جملة/قطاعي/مقاس)، واحتفظ به في رسائل المتابعة مثل «بكام» أو «ليه مش عارف السعر» ما لم يغيّره العميل صراحة، وطابقه باسم المتغير في القائمة.
مثال: إذا سأل النظام عن «جملة أو قطاعي» لشنطة محددة ورد العميل «جملة»، أعد productId للشنطة وvariant باسم «جملة» من القائمة.
إن لم يطابق أي منتج أعد productId null ولا تخترع منتجًا أو متغيرًا.`;

const norm = (s: string) => s.trim().toLowerCase()
  .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u0652ـ]/g, "").replace(/\s+/g, " ");

/** Names only (no prices) go to the matcher. */
export function catalogForMatching(items: CatalogProduct[]) {
  return items.map((i) => ({ id: i.id, name: i.name, variants: i.variants.map((v) => v.name) }));
}

export function findVariant(p: CatalogProduct, name: string | null | undefined): CatalogVariant | null {
  if (!name || !name.trim()) return null;
  const n = norm(name);
  return p.variants.find((v) => norm(v.name) === n) ?? p.variants.find((v) => norm(v.name).includes(n) || n.includes(norm(v.name))) ?? null;
}

/** Validate the AI's match: an id outside the catalog is ignored; a variant must belong to the product. */
export function parseMatch(raw: Record<string, unknown>, items: CatalogProduct[]): { product: CatalogProduct | null; variant: CatalogVariant | null } {
  const id = typeof raw["productId"] === "string" ? raw["productId"] : null;
  const product = items.find((i) => i.id === id) ?? null;
  if (!product) return { product: null, variant: null };
  return { product, variant: findVariant(product, typeof raw["variant"] === "string" ? raw["variant"] : null) };
}

export type PricingDecision =
  | { path: "C03"; price: number; variant: null }
  | { path: "C09"; price: number; variant: CatalogVariant }
  | { path: "C08"; options: string[] }
  | { path: "K11" };

export function decidePricing(p: CatalogProduct, chosen: CatalogVariant | null): PricingDecision {
  if (chosen && typeof chosen.price === "number") return { path: "C09", price: chosen.price, variant: chosen };
  if (typeof p.price === "number") return { path: "C03", price: p.price, variant: null };
  const priced = p.variants.filter((v) => typeof v.price === "number");
  if (priced.length === 1) return { path: "C09", price: priced[0]!.price as number, variant: priced[0]! };
  if (priced.length > 1) return { path: "C08", options: priced.map((v) => v.name) };
  return { path: "K11" };
}

/** Facts the reply may cite: only the approved price for this decision (none when asking or handing over). */
export function pricedFacts(p: CatalogProduct, d: PricingDecision) {
  if (d.path === "C03") return { name: p.name, price: d.price, variants: [] };
  if (d.path === "C09") return { name: `${p.name} (${d.variant.name})`, price: d.price, variants: [{ name: d.variant.name, price: d.price, stock: d.variant.stock }] };
  return { name: p.name, price: null, variants: [] };
}

export const askVariant = (name: string, options: string[]) =>
  `${name} متوفرة عندنا بأكثر من اختيار (${options.join(" و")})، تحب تعرف سعر أنهي فيهم؟`;
export const HANDOVER_PRICE = "هيتواصل معاك مسؤول المبيعات حالًا يوضح لك السعر.";

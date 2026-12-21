// Pure catalog/pricing rules for the runtime: AI product matching is validated here, and the pricing tree
// (C03 direct price → C09 chosen variant → C08 ask which variant → K11 hand to a human) is decided in code.

export interface CatalogVariant { id?: string; name: string; price: number | null; stock: number | null; image?: string | null }
export interface CatalogProduct { id: string; name: string; price: number | null; variants: CatalogVariant[]; images?: string[]; description?: string | null }

/** Fixed C15 instruction: match only the base product, never select or infer a variant. */
export const C15_INSTRUCTIONS = `أنت تطابق كلام العميل مع منتج أساسي من القائمة المعطاة فقط.
أعد JSON فقط بهذه الصيغة دون أي نص آخر: {"productId":"<id من القائمة>"|null}.
اقرأ رسالة العميل الحالية وسياق المحادثة.
قواعد إلزامية:
1. طابق اسم المنتج الأساسي فقط، ولا تختر أي متغير أو مواصفة فرعية في هذه الخطوة.
2. إذا كان العميل يشير إلى منتج محدد أو يسأل عنه أعد productId الخاص به.
3. إن لم يطابق كلام العميل أي منتج من القائمة أعد productId: null ولا تخترع منتجًا من عندك.`;

/** Fixed C37 instruction: select only a clearly requested active catalog variant. */
export const C37_INSTRUCTIONS = `أنت تحدد المتغير المطلوب لمنتج معين بناءً على كلام العميل وقائمة المتغيرات النشطة المتاحة فقط.
أعد JSON فقط بهذه الصيغة: {"variantId":"<id المتغير أو اسمه>"|null,"confidence":"high"|"low"|"none"}.
قواعد إلزامية:
1. لا تختر أي متغير لمجرد أنه موجود في القائمة؛ إذا كان سؤال العميل عامًا عن السعر أو المنتج (مثل «بكام»، «السعر كام»، «سعرها») ولم يطلب متغيرًا محددًا، أعد variantId: null مع confidence: "none".
2. إذا ذكر العميل المتغير صراحة بلسانه (مثل «عرض القطعتين»، «جملة»، «قطاعي»، أو اسم خيار معروض عليه)، طابق هذا المتغير وأعد معرفه أو اسمه مع confidence: "high".
3. كلمة «قطعة» أو «الواحدة»:
   - إذا كان اسم المتغير المسجل في الكتالوج صراحة هو «بالقطعة» أو «قطعة» وكان العميل يطلب شراء قطعة، اختر هذا المتغير.
   - إذا كان للمنتج سعر أساسي والمتغير يمثل عرضًا متعددًا (مثل «عدد 2») وسأل العميل «الواحدة بكام» أو «سعر القطعة»، أعد variantId: null ليعتمد السعر الأساسي.
4. إذا كان اختيار المتغير مفهومًا بوضوح ومؤكدًا من سياق المحادثة المباشر، يمكنك اعتماده؛ أما إن لم يتضح الخيار بثقة تامة فأعد variantId: null.
5. لا تخترع أبدًا أي متغير أو معرف غير موجود في القائمة المعطاة.`;

const norm = (s: string) => s.trim().toLowerCase()
  .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u0652ـ]/g, "").replace(/\s+/g, " ");

/** Names only (no prices or variants) go to the base-product matcher. */
export function catalogForMatching(items: CatalogProduct[]) {
  return items.map((i) => ({ id: i.id, name: i.name }));
}

/** Validate the AI's product match against the supplied catalog. */
export function parseProductMatch(raw: Record<string, unknown>, items: CatalogProduct[]): CatalogProduct | null {
  const id = typeof raw["productId"] === "string" ? raw["productId"] : null;
  return items.find((i) => i.id === id) ?? null;
}

export function findVariant(p: CatalogProduct, name: string | null | undefined): CatalogVariant | null {
  if (!name || !name.trim()) return null;
  const n = norm(name);
  return p.variants.find((v) => norm(v.name) === n) ?? p.variants.find((v) => norm(v.name).includes(n) || n.includes(norm(v.name))) ?? null;
}

/** C38: accept a selected variant only when its id or name belongs to the active variants passed in. */
export function parseVariantMatch(raw: Record<string, unknown>, variants: CatalogVariant[]): CatalogVariant | null {
  if (!raw || typeof raw !== "object") return null;
  const choice = typeof raw["variantId"] === "string" ? raw["variantId"].trim() : (typeof raw["variant"] === "string" ? raw["variant"].trim() : null);
  if (!choice) return null;
  const normalizedChoice = norm(choice);
  const byId = variants.find((v) => v.id && norm(v.id) === normalizedChoice);
  if (byId) return byId;
  return variants.find((v) => norm(v.name) === normalizedChoice)
    ?? variants.find((v) => norm(v.name).includes(normalizedChoice) || normalizedChoice.includes(norm(v.name)))
    ?? null;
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
  if (d.path === "C03") return { name: p.name, price: d.price, variants: [], description: p.description ?? null };
  if (d.path === "C09") return { name: `${p.name} (${d.variant.name})`, price: d.price, variants: [{ name: d.variant.name, price: d.price, stock: d.variant.stock }], description: p.description ?? null };
  return { name: p.name, price: null, variants: [], description: p.description ?? null };
}

export const askVariant = (name: string, options: string[]) =>
  `${name} متوفرة عندنا بأكثر من اختيار (${options.join(" و")})، تحب تعرف سعر أنهي فيهم؟`;
export const HANDOVER_PRICE = "هيتواصل معاك مسؤول المبيعات حالًا يوضح لك السعر.";

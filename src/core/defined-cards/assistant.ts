import { z } from "zod";
import { DEFINED_CARD_IDS, type CardId } from "./types";
import { getCardDefinition, isValidCardId } from "./registry";

export const extractedInstructionRuleSchema = z.object({
  cardId: z
    .string()
    .refine(isValidCardId, "معرّف البطاقة غير صالح")
    .transform((value) => value as CardId),
  rule: z.string().trim().min(5).max(4000),
  reason: z.string().trim().min(1).max(500),
});

export type ExtractedInstructionRule = z.infer<typeof extractedInstructionRuleSchema>;

export const assistantDistributionPlanSchema = z.object({
  rules: z.array(extractedInstructionRuleSchema).max(50),
});

export type AssistantDistributionPlan = z.infer<typeof assistantDistributionPlanSchema>;

export interface InstructionDistributionPreview {
  cardId: CardId;
  cardTitle: string;
  originalInstructions: string;
  newRule: string;
  reason: string;
  previewInstructions: string;
  isAppended: boolean;
  skipReason?: string;
}

export const ASSISTANT_EXTRACTION_PROMPT = `
أنت مساعد تفكيك تعليمات التاجر في Modrator. حوّل نص التاجر إلى قواعد ذرية صريحة، كل قاعدة مستقلة وقابلة للإضافة كما هي.
لا تعِد كتابة تعليمات البطاقات ولا تلخصها ولا تدمج قواعد متعددة في قاعدة واحدة.
دورك حصراً هو فهم نص التاجر، وإعادة صياغته بشكل منظم وواضح ومفهوم، وتقسيمه إلى قواعد مستقلة قابلة للتنفيذ والتوزيع.
ممنوع منعاً باتاً اختصار النص أو تلخيصه تلخيصاً مخلاً أو دمج عدة نقاط في سطر عام أو تجاهل أو حذف أي عنصر أو شرط أو استثناء أو رقم أو مثال أو نبرة أو أسلوب أو تنسيق ذكره التاجر.
إذا كان النص طويلاً أو متعدد الأفكار، فقسّمه إلى عدة عناصر مستقلة داخل rules بحيث يحفظ كل عنصر تفصيل فكرته كاملاً دون إسقاط أي جزء.
استخدم أحد معرفات البطاقات الـ10 التالية فقط:
${DEFINED_CARD_IDS.map((id) => `- ${id}: ${getCardDefinition(id).nameAr} — ${getCardDefinition(id).description}`).join("\n")}
لا تتجاهل أو تحذف أي عنصر قابل للتنفيذ؛ أدرجه في أقرب بطاقة مناسبة من البطاقات الـ10 التالية مع الحفاظ على كامل تفاصيله.
ممنوع اختراع معرفات أو بطاقات جديدة. كل عنصر يجب أن يحتوي cardId وrule وreason، دون نصوص خارج JSON. أخرج JSON فقط بهذا الشكل:
{"rules":[{"cardId":"card_shipping_policy","rule":"قاعدة ذرية واضحة","reason":"سبب الربط"}]}
`;

export function parseAssistantPlanFlexible(raw: unknown): {
  rules: ExtractedInstructionRule[];
  droppedCount: number;
  issues: string[];
} {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && "rules" in raw && Array.isArray(raw.rules)
      ? raw.rules
      : null;
  if (!items) throw new Error("تنسيق خطة توزيع التعليمات غير صالح");
  const rules: ExtractedInstructionRule[] = [];
  const issues: string[] = [];
  let droppedCount = 0;
  for (const [index, item] of items.entries()) {
    const value = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const candidate = {
      cardId: typeof value["cardId"] === "string" ? value["cardId"].trim().toLowerCase() : "",
      rule: typeof value["rule"] === "string" ? value["rule"].trim() : "",
      reason:
        typeof value["reason"] === "string" && value["reason"].trim()
          ? value["reason"].trim()
          : "توجيه مضاف من نص التاجر",
    };
    const parsed = extractedInstructionRuleSchema.safeParse(candidate);
    if (!parsed.success) {
      droppedCount += 1;
      issues.push(`العنصر ${index + 1}: ${parsed.error.issues[0]?.message ?? "غير صالح"}`);
    } else if (rules.length < 50) rules.push(parsed.data);
  }
  return { rules, droppedCount, issues };
}

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ar")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[\s\u200f\u200e]+/g, " ")
    .replace(/[\p{P}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenSimilarity(left: string, right: string): number {
  const a = new Set(normalize(left).split(" ").filter(Boolean));
  const b = new Set(normalize(right).split(" ").filter(Boolean));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  return intersection / Math.max(a.size, b.size);
}

export function safeAppendInstruction(
  existingInstructions: string,
  newRule: string,
): { updatedText: string; isAppended: boolean; reason?: string } {
  const trimmedRule = newRule.trim();
  const normalizedExisting = normalize(existingInstructions);
  const normalizedRule = normalize(trimmedRule);
  if (!normalizedRule)
    return { updatedText: existingInstructions, isAppended: false, reason: "القاعدة فارغة" };
  if (normalizedExisting.includes(normalizedRule) || normalizedRule.includes(normalizedExisting)) {
    return {
      updatedText: existingInstructions,
      isAppended: false,
      reason: "القاعدة موجودة بالفعل",
    };
  }
  const existingRules = existingInstructions.split(/\n+/).filter(Boolean);
  if (existingRules.some((rule) => tokenSimilarity(rule, trimmedRule) >= 0.92)) {
    return {
      updatedText: existingInstructions,
      isAppended: false,
      reason: "القاعدة مكررة بدرجة تطابق عالية",
    };
  }
  return {
    updatedText: `${existingInstructions}\n\n• توجيه إضافي: ${trimmedRule}`,
    isAppended: true,
  };
}

export function normalizeStoreEntityName(value: string): string {
  return normalize(value);
}

export function normalizePhoneDigits(value: string): string {
  const digits = normalizeFlexibleDigits(value).replace(/\D/g, "");
  const egyptianMobile = digits.match(/^20(1[0125]\d{8})$/);
  return egyptianMobile ? `0${egyptianMobile[1]}` : digits;
}

function phoneSearchCandidates(value: string): string[] {
  const digits = normalizePhoneDigits(value);
  if (!digits) return [];
  const candidates = new Set([digits]);
  if (digits.startsWith("20") && digits.length > 2) {
    const national = digits.slice(2);
    candidates.add(national);
    if (!national.startsWith("0")) candidates.add(`0${national}`);
  }
  if (digits.startsWith("0") && digits.length > 1) {
    const national = digits.slice(1);
    candidates.add(national);
    candidates.add(`20${national}`);
  }
  if (/^1[0125]\d{8}$/.test(digits)) {
    candidates.add(`0${digits}`);
    candidates.add(`20${digits}`);
  }
  return [...candidates].filter((candidate) => candidate.length >= 3);
}

export function matchesCustomerSearch(
  customer: {
    name: string;
    phone: string | null;
    alternatePhone: string | null;
    conversationPhones: string[];
  },
  rawQuery: string,
): boolean {
  if (!rawQuery.trim()) return true;
  const normalizedQuery = normalizeStoreEntityName(rawQuery);
  if (normalizedQuery && normalizeStoreEntityName(customer.name).includes(normalizedQuery)) {
    return true;
  }
  const queryPhones = phoneSearchCandidates(rawQuery);
  if (!queryPhones.length) return false;
  const customerPhones = [customer.phone, customer.alternatePhone, ...customer.conversationPhones]
    .filter((phone): phone is string => Boolean(phone))
    .flatMap(phoneSearchCandidates);
  return queryPhones.some((queryPhone) =>
    customerPhones.some(
      (customerPhone) =>
        queryPhone.length >= 3 &&
        customerPhone.length >= 3 &&
        (customerPhone.includes(queryPhone) || queryPhone.includes(customerPhone)),
    ),
  );
}

export interface AssistantShippingRegionSnapshot {
  id: string;
  name: string;
  price: number;
}

export interface AssistantVariantSnapshot {
  id: string;
  itemId: string;
  name: string;
  price: number | null;
  notes: string | null;
}

export interface AssistantProductSnapshot {
  id: string;
  name: string;
  price: number | null;
  description: string | null;
  variants: AssistantVariantSnapshot[];
}

export interface AssistantStoreContext {
  defaultShippingFee: number | null;
  regions: AssistantShippingRegionSnapshot[];
  products: AssistantProductSnapshot[];
  targetProduct?: { id: string; name: string } | null;
}

export const extractedOrderItemSchema = z.object({
  itemId: z.string().trim().nullable().optional(),
  variantId: z.string().trim().nullable().optional(),
  itemName: z.string().trim().min(1).max(200),
  quantity: z.number().finite().positive().max(10000).optional(),
  unitPrice: z.number().finite().min(0).max(10_000_000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const extractedManualOrderSchema = z.object({
  recipientName: z.string().trim().max(200).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  shippingCity: z.string().trim().max(120).nullable().optional(),
  shippingAddress: z.string().trim().max(1000).nullable().optional(),
  shippingAmount: z.number().finite().min(0).max(1_000_000).nullable().optional(),
  discountAmount: z.number().finite().min(0).max(1_000_000).nullable().optional(),
  total: z.number().finite().min(0).max(10_000_000).nullable().optional(),
  notes: z.string().trim().max(4000).nullable().optional(),
  items: z.array(extractedOrderItemSchema).max(50).optional(),
});

export type ExtractedManualOrder = z.infer<typeof extractedManualOrderSchema>;

const assistantReason = z.string().trim().min(1).max(500);
const assistantPrice = (maximum: number) => z.number().finite().min(0).max(maximum);

export const shippingActionSchema = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("create_region"),
      name: z.string().trim().min(1).max(120),
      price: assistantPrice(1_000_000),
      reason: assistantReason,
    }),
    z.object({
      type: z.literal("update_region_price"),
      regionId: z.string().trim().nullable(),
      name: z.string().trim().max(120).nullable(),
      price: assistantPrice(1_000_000),
      reason: assistantReason,
    }),
    z.object({
      type: z.literal("set_default_fee"),
      price: assistantPrice(1_000_000),
      reason: assistantReason,
    }),
  ])
  .superRefine((value, context) => {
    if (value.type === "update_region_price" && !value.regionId && !value.name) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "يلزم معرف المنطقة أو اسمها" });
    }
  });
export type ShippingAction = z.infer<typeof shippingActionSchema>;

export const catalogActionSchema = z
  .discriminatedUnion("type", [
    z.object({
      type: z.literal("append_product_description"),
      itemId: z.string().trim().min(1),
      text: z.string().trim().min(2).max(4000),
      reason: assistantReason,
    }),
    z.object({
      type: z.literal("update_product_price"),
      itemId: z.string().trim().min(1),
      price: assistantPrice(10_000_000),
      reason: assistantReason,
    }),
    z.object({
      type: z.literal("create_variant"),
      itemId: z.string().trim().min(1),
      name: z.string().trim().min(1).max(120),
      price: assistantPrice(Number.MAX_VALUE).nullable(),
      notes: z.string().max(4000).nullable(),
      reason: assistantReason,
    }),
    z.object({
      type: z.literal("update_variant"),
      itemId: z.string().trim().min(1),
      variantId: z.string().trim().min(1),
      name: z.string().trim().max(120).nullable(),
      price: assistantPrice(Number.MAX_VALUE).nullable(),
      notes: z.string().max(4000).nullable(),
      reason: assistantReason,
    }),
  ])
  .superRefine((value, context) => {
    if (
      value.type === "update_variant" &&
      value.name === null &&
      value.price === null &&
      value.notes === null
    ) {
      context.addIssue({ code: z.ZodIssueCode.custom, message: "يلزم حقل واحد على الأقل للتعديل" });
    }
  });
export type CatalogAction = z.infer<typeof catalogActionSchema>;

export const rejectedRequestSchema = z.object({
  kind: z.string().trim().min(1).max(120),
  detail: z.string().trim().min(1).max(1000),
});

export interface ExtendedAssistantPlan {
  rules: ExtractedInstructionRule[];
  shippingActions: ShippingAction[];
  catalogActions: CatalogAction[];
  rejectedRequests: Array<{ kind: string; detail: string }>;
  droppedCount: number;
  issues: string[];
}

function normalizeFlexibleDigits(value: string): string {
  const digits = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
  return value
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digits.indexOf(digit) % 10))
    .replace(/[٬,]/g, "")
    .replace(/٫/g, ".");
}

function toNonNegativeNumber(value: unknown): number | null {
  const candidate =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(normalizeFlexibleDigits(value.trim()))
        : NaN;
  return Number.isFinite(candidate) && candidate >= 0 ? candidate : null;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeManualOrderNumericValue(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const normalized = normalizeFlexibleDigits(value.trim());
  if (!normalized) return value;
  const numeric = Number(normalized);
  return Number.isFinite(numeric) ? numeric : value;
}

export function parseExtractedManualOrderFlexible(raw: unknown): ExtractedManualOrder {
  const root = recordValue(raw);
  const result: Record<string, unknown> = {};
  const fieldNames = [
    "recipientName",
    "phone",
    "shippingCity",
    "shippingAddress",
    "shippingAmount",
    "discountAmount",
    "total",
    "notes",
  ] as const;
  const numericFields = new Set(["shippingAmount", "discountAmount", "total"]);
  for (const fieldName of fieldNames) {
    if (!(fieldName in root) || root[fieldName] === undefined) continue;
    const rawValue = root[fieldName];
    const candidate = numericFields.has(fieldName)
      ? normalizeManualOrderNumericValue(rawValue)
      : rawValue;
    const parsed = extractedManualOrderSchema.shape[fieldName].safeParse(candidate);
    if (parsed.success) result[fieldName] = parsed.data;
  }

  if (Array.isArray(root["items"])) {
    const items = root["items"].slice(0, 50).flatMap((rawItem) => {
      const item = recordValue(rawItem);
      const candidate: Record<string, unknown> = {};
      for (const fieldName of [
        "itemId",
        "variantId",
        "itemName",
        "quantity",
        "unitPrice",
        "notes",
      ] as const) {
        if (!(fieldName in item) || item[fieldName] === undefined) continue;
        const rawValue = item[fieldName];
        candidate[fieldName] =
          fieldName === "quantity" || fieldName === "unitPrice"
            ? normalizeManualOrderNumericValue(rawValue)
            : rawValue;
      }
      const parsed = extractedOrderItemSchema.safeParse(candidate);
      return parsed.success ? [parsed.data] : [];
    });
    const parsedItems = extractedManualOrderSchema.shape.items.safeParse(items);
    if (parsedItems.success) result["items"] = parsedItems.data;
  }

  const parsed = extractedManualOrderSchema.safeParse(result);
  return parsed.success ? parsed.data : {};
}

function withFlexibleNumbers(value: unknown): unknown {
  const record = recordValue(value);
  if (
    record["type"] === "create_region" ||
    record["type"] === "update_region_price" ||
    record["type"] === "set_default_fee" ||
    record["type"] === "update_product_price"
  ) {
    const price = toNonNegativeNumber(record["price"]);
    return { ...record, price: price ?? record["price"] };
  }
  if (record["type"] === "create_variant" || record["type"] === "update_variant") {
    const price = record["price"] === null ? null : toNonNegativeNumber(record["price"]);
    return { ...record, price: price ?? record["price"] };
  }
  return value;
}

export function parseExtendedAssistantPlanFlexible(raw: unknown): ExtendedAssistantPlan {
  const root = recordValue(raw);
  const rulesRaw = Array.isArray(raw) ? raw : Array.isArray(root["rules"]) ? root["rules"] : [];
  const shippingRaw = Array.isArray(root["shippingActions"]) ? root["shippingActions"] : [];
  const catalogRaw = Array.isArray(root["catalogActions"]) ? root["catalogActions"] : [];
  const rejectedRaw = Array.isArray(root["rejectedRequests"]) ? root["rejectedRequests"] : [];
  const rules: ExtractedInstructionRule[] = [];
  const shippingActions: ShippingAction[] = [];
  const catalogActions: CatalogAction[] = [];
  const rejectedRequests: Array<{ kind: string; detail: string }> = [];
  const issues: string[] = [];
  let droppedCount = 0;
  const drop = (kind: string, index: number, message: string) => {
    droppedCount += 1;
    issues.push(`${kind} ${index + 1}: ${message}`);
  };

  for (const [index, item] of rulesRaw.entries()) {
    const parsed = parseAssistantPlanFlexible({ rules: [item] });
    if (!parsed.rules[0]) drop("قاعدة", index, parsed.issues[0] ?? "عنصر غير صالح");
    else if (rules.length < 50) rules.push(parsed.rules[0]);
    else drop("قاعدة", index, "تجاوز الحد الأقصى 50");
  }
  for (const [index, item] of shippingRaw.entries()) {
    const parsed = shippingActionSchema.safeParse(withFlexibleNumbers(item));
    if (!parsed.success)
      drop("عملية شحن", index, parsed.error.issues[0]?.message ?? "عنصر غير صالح");
    else if (shippingActions.length < 50) shippingActions.push(parsed.data);
    else drop("عملية شحن", index, "تجاوز الحد الأقصى 50");
  }
  for (const [index, item] of catalogRaw.entries()) {
    const value = recordValue(item);
    if (value["type"] === "create_product") {
      const detail =
        typeof value["name"] === "string" && value["name"].trim()
          ? `طلب إنشاء المنتج «${value["name"].trim()}» مرفوض؛ يمكن تعديل المنتجات الموجودة فقط.`
          : "طلب إنشاء منتج جديد مرفوض؛ يمكن تعديل المنتجات الموجودة فقط.";
      if (rejectedRequests.length < 20)
        rejectedRequests.push({ kind: "create_product_forbidden", detail });
      else drop("طلب مرفوض", index, "تجاوز الحد الأقصى 20");
      continue;
    }
    const parsed = catalogActionSchema.safeParse(withFlexibleNumbers(item));
    if (!parsed.success)
      drop("عملية كتالوج", index, parsed.error.issues[0]?.message ?? "عنصر غير صالح");
    else if (catalogActions.length < 50) catalogActions.push(parsed.data);
    else drop("عملية كتالوج", index, "تجاوز الحد الأقصى 50");
  }
  for (const [index, item] of rejectedRaw.entries()) {
    const parsed = rejectedRequestSchema.safeParse(item);
    if (!parsed.success)
      drop("طلب مرفوض", index, parsed.error.issues[0]?.message ?? "عنصر غير صالح");
    else if (rejectedRequests.length < 20) rejectedRequests.push(parsed.data);
    else drop("طلب مرفوض", index, "تجاوز الحد الأقصى 20");
  }
  return { rules, shippingActions, catalogActions, rejectedRequests, droppedCount, issues };
}

export function buildAssistantExtractionPrompt(context: AssistantStoreContext): string {
  let cards = DEFINED_CARD_IDS.map(
    (id) => `- ${id}: ${getCardDefinition(id).nameAr} — ${getCardDefinition(id).description}`,
  ).join("\n");
  if (context.targetProduct) {
    cards += `\n\nنطاق التوجيه الإلزامي: كل التعليمات والقواعد في هذا النص تخص المنتج [${context.targetProduct.id}] ${context.targetProduct.name} فقط. ممنوع تعديل أو إنشاء متغير أو وصف لأي منتج آخر. كل قاعدة في rules تخص هذا المنتج وحده، وكل عملية في catalogActions يجب أن تستهدف itemId === ${context.targetProduct.id} فقط.`;
  }
  const regions = context.regions.length
    ? context.regions.map((region) => `- [${region.id}] ${region.name}: ${region.price}`).join("\n")
    : "لا توجد مناطق مسجلة";
  const products = context.products.length
    ? context.products
        .map((product) =>
          [
            `- [${product.id}] ${product.name} (السعر: ${product.price ?? "غير محدد"})`,
            ...product.variants.map(
              (variant) =>
                `  * [${variant.id}] ${variant.name} (السعر: ${variant.price ?? "غير محدد"})`,
            ),
          ].join("\n"),
        )
        .join("\n")
    : "لا توجد منتجات مسجلة";
  return `أنت مساعد تفكيك تعليمات التاجر في Modrator. حوّل نص التاجر إلى عمليات واضحة وذرية، وأعد JSON صالحاً فقط دون أي نص خارجه.\n\nالبطاقات الـ10 المتاحة:\n${cards}\n\nسياق المتجر الحالي:\nسعر الشحن الافتراضي: ${context.defaultShippingFee ?? "غير محدد"}\nمناطق الشحن المسجلة:\n${regions}\nالمنتجات الموجودة ومتغيراتها:\n${products}\n\nقواعد الحفاظ الكامل على تفاصيل التاجر:\n- دورك فقط فهم كلام التاجر، وإعادة صياغته بشكل واضح ومنظم ومفهوم، وتقسيمه إلى عناصر وقواعد مستقلة قابلة للتطبيق كما وردت.\n- ممنوع الاختصار أو التلخيص المخل أو التجاهل: لا تحذف أي تفصيل أو شرط أو استثناء أو مثال أو رقم أو نبرة أو أسلوب أو تنسيق طلبه التاجر، ولا تختزل فقرة متعددة العناصر في جملة عامة واحدة.\n- إذا احتوى كلام التاجر على عدة أفكار أو شروط لنفس البطاقة، فوزّعها إلى عدة عناصر مستقلة في rules، كل عنصر لفكرة أو شرط واضح وكامل، أو أدرجها بصياغة واضحة تحفظ جميع التفاصيل والأمثلة والترتيب المقصود دون فقدان أي عنصر.\n- ينطبق منع الحذف والاختصار نفسه على append_product_description.text وcreate_variant.notes وupdate_variant.notes؛ أعد صياغة الكلام بوضوح دون حذف أي تفصيل أو مثال.\n- يجب أن يغطي الناتج 100% من عناصر كلام التاجر القابلة للتنفيذ، سواء كقواعد للبطاقات الـ10 أو عمليات شحن أو عمليات كتالوج أو طلبات مرفوضة لإنشاء منتج جديد.\n\nقواعد إلزامية:\n- ممنوع اختراع معرّفات cardId أو regionId أو itemId أو variantId.\n- ممنوع إنشاء منتج جديد نهائياً؛ إن طلب التاجر إنشاء منتج جديد أدرجه في rejectedRequests بـ { "kind": "create_product_forbidden", "detail": "..." }.\n- إذا ذكر التاجر منطقة شحن جديدة بسعرها وليست موجودة في القائمة أعلاه: استخدم create_region. إذا كانت موجودة بالفعل: استخدم update_region_price بالـ regionId الخاص بها.\n- إذا ذكر التاجر سعر الشحن الافتراضي أو سعر «باقي المحافظات»: استخدم set_default_fee.\n- أي قاعدة شحن عامة غير رقمية مثل مدة التوصيل أو طريقة الدفع تذهب إلى rules ببطاقة card_shipping_policy.\n- أي قاعدة تخص منتجاً موجوداً: وصف نصي ← append_product_description، سعر المنتج ← update_product_price، متغير جديد غير موجود لنفس المنتج ← create_variant، تعديل سعر/اسم/ملاحظات متغير موجود ← update_variant.\n- أي توجيه لا يخص منتجاً محدداً ولا سعر/منطقة شحن يذهب إلى rules في البطاقة المناسبة من البطاقات الـ10 فقط؛ لا تتجاهل أي عنصر قابل للتنفيذ، واستخدم أقرب بطاقة مناسبة إذا لم تنطبق فئة بوضوح. أضف القواعد تراكمياً ولا تطلب مسح التعليمات السابقة.\n- يجب أن يتبع كل عنصر صيغة المخطط المماثلة للمثال، وأن تذكر reason موجزاً. إذا لم يوجد إجراء في فئة ما فأرسل مصفوفة فارغة.\n\nمثال JSON الوحيد:\n${JSON.stringify(
    {
      rules: [{ cardId: "card_shipping_policy", rule: "...", reason: "..." }],
      shippingActions: [
        { type: "create_region", name: "طنطا", price: 65, reason: "..." },
        { type: "update_region_price", regionId: "...", name: null, price: 75, reason: "..." },
        { type: "set_default_fee", price: 70, reason: "..." },
      ],
      catalogActions: [
        { type: "append_product_description", itemId: "...", text: "...", reason: "..." },
        { type: "update_product_price", itemId: "...", price: 399, reason: "..." },
        {
          type: "create_variant",
          itemId: "...",
          name: "أسود - كبير",
          price: 420,
          notes: "...",
          reason: "...",
        },
        {
          type: "update_variant",
          itemId: "...",
          variantId: "...",
          name: null,
          price: 430,
          notes: null,
          reason: "...",
        },
      ],
      rejectedRequests: [],
    },
    null,
    2,
  )}\n`;
}

export function findMatchingShippingRegion(
  regions: ReadonlyArray<AssistantShippingRegionSnapshot>,
  regionId: string | null,
  name: string | null,
): AssistantShippingRegionSnapshot | null {
  if (regionId) {
    const byId = regions.find((region) => region.id === regionId);
    if (byId) return byId;
  }
  if (name) {
    const normalizedName = normalizeStoreEntityName(name);
    return (
      regions.find((region) => normalizeStoreEntityName(region.name) === normalizedName) ?? null
    );
  }
  return null;
}

export function findMatchingVariantByName(
  variants: ReadonlyArray<AssistantVariantSnapshot>,
  name: string,
): AssistantVariantSnapshot | null {
  const normalizedName = normalizeStoreEntityName(name);
  return (
    variants.find((variant) => normalizeStoreEntityName(variant.name) === normalizedName) ?? null
  );
}

export function buildManualOrderExtractionPrompt(params: {
  customerName: string;
  customerPhone: string | null;
  conversationPhones: string[];
  targetProduct: { id: string; name: string } | null;
  products: AssistantProductSnapshot[];
  regions: AssistantShippingRegionSnapshot[];
  defaultShippingFee: number | null;
}): string {
  const products = params.products.length
    ? params.products
        .map(
          (product) =>
            `- [${product.id}] ${product.name} (سعر الكتالوج: ${product.price ?? "غير محدد"})${product.variants.length ? `؛ المتغيرات: ${product.variants.map((variant) => `[${variant.id}] ${variant.name}`).join("، ")}` : ""}`,
        )
        .join("\n")
    : "لا توجد منتجات في الكتالوج";
  const regions = params.regions.length
    ? params.regions.map((region) => `- ${region.name}: ${region.price}`).join("\n")
    : "لا توجد مناطق شحن مسجلة";
  const targetHint = params.targetProduct
    ? `المنتج المختار كتلميح افتراضي عند عدم ذكر اسم منتج واضح: [${params.targetProduct.id}] ${params.targetProduct.name}. عند استخدامه أنشئ بنداً بهذا الاسم والمعرّف، ولا تفترض له سعراً إن لم يرد السعر صراحة في نص التاجر.`
    : "لا يوجد منتج مختار كتلميح افتراضي.";
  return `استخرج بيانات الطلب من نص التاجر فقط، وأعد JSON صالحاً فقط مطابقاً لهذا الشكل: {"recipientName":null,"phone":null,"shippingCity":null,"shippingAddress":null,"shippingAmount":null,"discountAmount":null,"total":null,"notes":null,"items":[]}؛ يجوز حذف أي مفتاح لا تتوفر قيمته، ويجوز أن تكون items مصفوفة فارغة.\n\nمعلومات العميل للاسترشاد في ربط الطلب لا لافتراض محتوى الطلب: الاسم «${params.customerName}»، الهاتف المسجل «${params.customerPhone ?? "غير متوفر"}»، أرقام محادثته: ${JSON.stringify(params.conversationPhones)}.\n${targetHint}\n\nالمنتجات ومتغيراتها المتاحة للمطابقة:\n${products}\nمناطق الشحن المسجلة:\n${regions}\nسعر الشحن الافتراضي المسجل (للاسترشاد فقط، لا تضعه في shippingAmount إذا لم يذكره النص): ${params.defaultShippingFee ?? "غير محدد"}.\n\nقواعد إلزامية: لا تفترض أو تخترع أي قيمة غير مذكورة في نص التاجر؛ اترك الخانة الغائبة null أو احذفها. لا تستخدم سعر الكتالوج أو الشحن الافتراضي كسعر مستخرج إن لم يذكره النص صراحة. لا تُنشئ بنداً إلا إذا ذكر النص صنفاً أو كان هناك منتج مختار كتلميح افتراضي. يجب أن يحتوي كل بند على itemName واضح كما ورد أو على اسم المنتج المختار. استخدم itemId وvariantId فقط من القائمة أعلاه عند تطابق واضح، وإلا null. quantity عدد موجب إذا ذُكر، وإلا احذفها كي يطبّق النظام كمية البند الافتراضية 1. يمكن حفظ النص غير المنظم في notes دون إسقاط تفاصيله. أخرج JSON فقط دون markdown أو شرح.`;
}

export function scopeRuleToProduct(rule: string, productName: string | null): string {
  const trimmedRule = rule.trim();
  if (!productName) return trimmedRule;
  const prefix = `[يخص المنتج: ${productName}]`;
  return trimmedRule.startsWith(prefix) ? trimmedRule : `${prefix} ${trimmedRule}`;
}

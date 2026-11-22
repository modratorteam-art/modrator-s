// Central Data Registry (pure). Every id the AI may request maps to a real table/column here.
// Stage 1 receives only the 11 official indexes + policy existence (names, ids, descriptions) — never stored values.
// Owner-defined fields (public.data_fields) join the built-in fields at runtime as "cf_<field_key>".
import { normalizeSituation } from "@/core/guidance";

export type AccountType = "ecommerce" | "services";
export type EntityType = "product" | "variant" | "guidance" | "recommendation" | "policy" | "customer" | "order" | "catalog" | "business" | "interaction" | "operation" | "style" | "message" | "conversation" | "rule";
export type Selector = "current" | "by_id" | "latest" | "active" | "all_relevant" | "all_for_item" | "for_item";
export type IndexId = "items" | "item_fields" | "cards" | "card_components" | "variants" | "variant_fields" | "customer_fields" | "order_fields" | "data_sources" | "recommendation_types" | "recommendation_fields";
export type FieldScope = "item" | "variant" | "customer" | "order" | "guidance" | "offer" | "faq";

export interface RegistryField { id: string; name: string; description: string; table: string; column: string; type: string }
export interface RegistrySource {
  id: string; name: string; description: string; entity: EntityType; access: "workspace" | "conversation_customer" | "system";
  selectors: Selector[]; systems: AccountType[]; index: IndexId | null; fields: RegistryField[];
  /** Owner-defined fields of this scope are added at runtime. */
  dynamicScope?: FieldScope;
  /** Sent automatically to stage 2; never requested. */
  auto?: boolean;
  /** Fields used when a request names none (kept small on purpose). */
  defaults: string[];
}

const BOTH: AccountType[] = ["ecommerce", "services"];
const f = (id: string, name: string, description: string, table: string, column: string, type = "text"): RegistryField => ({ id, name, description, table, column, type });

export const REGISTRY_VERSION = "registry-v3-title-executor";
export const CUSTOM_PREFIX = "cf_";
export const customFieldId = (key: string) => `${CUSTOM_PREFIX}${key}`;

export const OFFICIAL_INDEXES: { id: IndexId; name: string; description: string }[] = [
  { id: "items", name: "فهرس أسماء المنتجات/الخدمات", description: "العناصر المتاحة ومعرفاتها" },
  { id: "item_fields", name: "فهرس مكونات المنتج/الخدمة", description: "الخانات المتاحة لكل عنصر دون قيمها" },
  { id: "cards", name: "فهرس عناوين بطاقات التوجيه", description: "البطاقات وأهدافها وحالات تفعيلها" },
  { id: "card_components", name: "فهرس مكونات بطاقات التوجيه", description: "أنواع المحتوى داخل كل بطاقة دون نصها" },
  { id: "variants", name: "فهرس المتغيرات", description: "المتغيرات/الباقات والاختيارات المتاحة" },
  { id: "variant_fields", name: "فهرس مكونات المتغيرات", description: "خانات كل متغير دون القيم" },
  { id: "customer_fields", name: "فهرس مكونات بيانات العميل", description: "خانات سجل العميل" },
  { id: "order_fields", name: "فهرس مكونات الطلب", description: "خانات الطلب/الحجز" },
  { id: "data_sources", name: "فهرس مصادر البيانات وطرق الاسترجاع", description: "المصادر ومحددات الاسترجاع" },
  { id: "recommendation_types", name: "فهرس أنواع الكروس سيل والـ Up-Sell", description: "أنواع العروض والتوصيات" },
  { id: "recommendation_fields", name: "فهرس خانات الكروس سيل والـ Up-Sell", description: "خانات العروض دون قيمها" },
];

export const CARD_COMPONENTS: RegistryField[] = [
  f("instructions", "التعليمات الأساسية", "التوجيه العام للبطاقة", "guidance_cards", "instructions", "long_text"),
  f("do_instructions", "ما يجب فعله", "التصرفات المطلوبة", "guidance_cards", "do_text", "long_text"),
  f("dont_instructions", "ما يجب تجنبه", "التصرفات الممنوعة", "guidance_cards", "dont_text", "long_text"),
  f("activation_conditions", "شروط التفعيل", "متى تنطبق البطاقة بالتفصيل", "guidance_cards", "activation_conditions", "long_text"),
  f("resolution_steps", "خطوات الحل", "كيف تُعالج الحالة", "guidance_cards", "resolve_text", "long_text"),
  f("conflict_rules", "قواعد التعارض", "ما يحدث عند تعارضها مع بطاقات أخرى", "guidance_cards", "conflict_rules", "long_text"),
];
const CARD_COMPONENT_PURPOSE: Record<string, string> = {
  instructions: "اطلبه لمعرفة التوجيه العام", do_instructions: "اطلبه عند الحاجة لما يجب قوله أو فعله", dont_instructions: "اطلبه لمعرفة الممنوعات",
  activation_conditions: "اطلبه إن لم يكن واضحًا هل تنطبق البطاقة", resolution_steps: "اطلبه لخطوات معالجة الحالة", conflict_rules: "اطلبه عند وجود أكثر من بطاقة قد تتعارض",
};

export interface PolicyDef { key: string; name: string; description: string; type: string; system: AccountType }
export const POLICY_DEFS: PolicyDef[] = [
  { key: "shipping_and_return_policy", name: "سياسة الشحن والاستبدال", description: "سياسة الشحن والاستبدال الخاصة بالحساب", type: "shipping_returns", system: "ecommerce" },
  { key: "privacy_policy", name: "سياسة الخصوصية", description: "سياسة الخصوصية الخاصة بالحساب", type: "privacy", system: "services" },
];
export const policiesFor = (system: AccountType) => POLICY_DEFS.filter((p) => p.system === system);

export const DATA_REGISTRY: RegistrySource[] = [
  { id: "product", name: "بيانات المنتج/الخدمة", description: "خانات منتج أو خدمة محددة (entity_id = item_id)", entity: "product", access: "workspace", selectors: ["by_id", "current"], systems: BOTH, index: "item_fields", dynamicScope: "item",
    defaults: ["name", "summary"], fields: [
      f("name", "الاسم", "اسم المنتج/الخدمة", "catalog_items", "name"),
      f("summary", "الوصف المختصر", "سطر تعريفي قصير", "catalog_items", "summary"),
      f("description", "الوصف التفصيلي", "الوصف الكامل", "catalog_items", "description", "long_text"),
      f("selling_price", "السعر الأساسي", "سعر البيع الأساسي والعملة", "catalog_items", "price, currency", "money"),
      f("specs", "الخصائص العامة", "الخصائص المسجلة التي تنطبق على كل المتغيرات", "catalog_items", "attributes", "list"),
      f("options", "قائمة المتغيرات وأسعارها", "أسماء المتغيرات/الباقات النشطة وأسعارها", "item_variants", "name, price", "list"),
      f("availability", "حالة الإتاحة", "هل العنصر نشط ومتاح", "catalog_items", "status"),
      f("images", "الصورة", "رابط صورة العنصر", "catalog_items", "image_url"),
      f("item_notes", "معلومات إضافية مسجلة", "معلومات قديمة مسجلة على العنصر", "item_knowledge", "title, body", "long_text"),
      f("updated_at", "آخر تحديث", "تاريخ آخر تعديل للبيانات", "catalog_items", "updated_at", "date"),
    ] },
  { id: "variant", name: "بيانات المتغير/الباقة", description: "خانات متغير محدد (by_id: entity_id = variant_id) أو كل متغيرات عنصر (all_for_item: entity_id = item_id)", entity: "variant", access: "workspace", selectors: ["by_id", "all_for_item"], systems: BOTH, index: "variant_fields", dynamicScope: "variant",
    defaults: ["variant_name", "price"], fields: [
      f("variant_name", "اسم المتغير", "مثل: أسود، مقاس 42، باقة شهرية", "item_variants", "name"),
      f("option_type", "نوع المتغير", "مثل: اللون، المقاس، السعة", "item_variants", "option_type"),
      f("price", "سعر المتغير", "سعر هذا الاختيار", "item_variants", "price", "money"),
      f("stock", "الكمية المتاحة", "المخزون المسجل", "item_variants", "stock", "number"),
      f("availability", "حالة التوفر", "نشط أو موقوف ونفاد المخزون", "item_variants", "status, stock"),
      f("specs", "مواصفات المتغير", "خصائص خاصة بهذا الاختيار", "item_variants", "attributes", "list"),
      f("notes", "ملاحظات المتغير", "ملاحظات مسجلة على الاختيار", "item_variants", "notes", "long_text"),
      f("image", "صورة المتغير", "رابط الصورة", "item_variants", "image_url"),
    ] },
  { id: "guidance", name: "بطاقة توجيه", description: "مكونات بطاقة محددة (entity_id = card_id، field_ids = مكونات البطاقة)", entity: "guidance", access: "workspace", selectors: ["by_id"], systems: BOTH, index: "card_components",
    defaults: ["do_instructions", "dont_instructions"], fields: CARD_COMPONENTS },
  { id: "customer", name: "بيانات العميل", description: "سجل عميل المحادثة فقط (selector current_customer)", entity: "customer", access: "conversation_customer", selectors: ["current"], systems: BOTH, index: "customer_fields", dynamicScope: "customer",
    defaults: ["name"], fields: [
      f("name", "الاسم", "اسم العميل المسجل", "customers", "name"),
      f("phone", "رقم الهاتف", "الهاتف المسجل", "customers", "phone"),
      f("email", "البريد الإلكتروني", "البريد المسجل", "customers", "email"),
      f("status", "حالة العميل", "نشط أو مؤرشف", "customers", "status"),
      f("notes", "ملاحظات التعامل", "ملاحظات الفريق على العميل", "customers", "notes", "long_text"),
      f("first_seen", "تاريخ أول تعامل", "تاريخ إنشاء السجل", "customers", "created_at", "date"),
      f("orders_count", "عدد الطلبات/الحجوزات", "إجمالي العدد", "orders|bookings", "count(*)", "number"),
      f("delivered_count", "المستلمة/المكتملة", "عدد المكتمل", "orders|bookings", "count(status)", "number"),
      f("cancelled_count", "الملغاة", "عدد الملغى", "orders|bookings", "count(status)", "number"),
      f("previous_orders", "الطلبات السابقة وحالاتها", "آخر 5 مراجع وحالاتها", "orders|bookings", "reference, status", "list"),
    ] },
  { id: "order", name: "بيانات الطلب/الحجز", description: "طلبات عميل المحادثة فقط: latest_order | active_orders | order_by_id (entity_id = رقم الطلب) | all_relevant", entity: "order", access: "conversation_customer", selectors: ["latest", "active", "by_id", "all_relevant"], systems: BOTH, index: "order_fields", dynamicScope: "order",
    defaults: ["reference", "status"], fields: [
      f("reference", "رقم الطلب", "المرجع الظاهر للعميل", "orders|bookings", "reference|id"),
      f("created_at", "تاريخ الإنشاء", "تاريخ إنشاء الطلب", "orders|bookings", "created_at", "date"),
      f("status", "الحالة الحالية", "الحالة المسجلة", "orders|bookings", "status"),
      f("status_updated_at", "آخر تحديث للحالة", "وقت تغيير الحالة", "orders|bookings", "status_updated_at|updated_at", "date"),
      f("source", "مصدر الحالة", "من سجّل الحالة", "orders", "status_source"),
      f("items", "المنتجات/الخدمات", "العناصر في الطلب", "order_items|catalog_items", "item_name|name", "list"),
      f("quantities", "الكميات", "كمية كل عنصر", "order_items", "quantity", "list"),
      f("unit_prices", "سعر كل عنصر", "سعر الوحدة المسجل", "order_items", "unit_price", "list"),
      f("total", "الإجمالي", "المبلغ الإجمالي والعملة", "orders", "total, currency", "money"),
      f("scheduled_at", "موعد الحجز", "موعد الخدمة المحجوزة", "bookings", "scheduled_at", "date"),
    ] },
  { id: "order_context", name: "سياق الطلبات", description: "هل للعميل طلب مفتوح أو عدة طلبات، وما المطلوب لتحديد الطلب", entity: "order", access: "conversation_customer", selectors: ["current"], systems: BOTH, index: null,
    defaults: ["has_open", "multiple_active"], fields: [
      f("has_open", "هل يوجد طلب مفتوح", "", "orders|bookings", "status"), f("has_previous", "هل توجد طلبات سابقة", "", "orders|bookings", "count(*)"),
      f("multiple_active", "هل يوجد أكثر من طلب نشط", "", "orders|bookings", "status"), f("target_order", "الطلب المقصود عند وجود طلب نشط واحد", "", "orders|bookings", "reference"),
      f("link_clarity", "مدى وضوح الطلب المقصود", "", "orders|bookings", "status"), f("needed_to_identify", "المراجع المطلوب الاختيار بينها", "", "orders|bookings", "reference"),
      f("last_action", "آخر حالة مسجلة", "", "orders|bookings", "reference, status"),
    ] },
  { id: "recommendation", name: "عروض الكروس سيل والـ Up-Sell", description: "عروض عنصر أساسي (for_item: entity_id = item_id، type_id = recommendation_type_id اختياري) أو عرض محدد (by_id: entity_id = offer_id)", entity: "recommendation", access: "workspace", selectors: ["for_item", "by_id"], systems: BOTH, index: "recommendation_fields", dynamicScope: "offer",
    defaults: ["offer_name", "suggested_item", "offer_price"], fields: [
      f("offer_name", "اسم العرض", "", "product_recommendations", "name"),
      f("recommendation_type", "نوع العرض", "Cross-Sell / Up-Sell / غيره", "recommendation_types", "name, category"),
      f("base_item", "العنصر الأساسي", "", "product_recommendations→catalog_items", "base_item_id"),
      f("suggested_item", "العنصر المقترح", "", "product_recommendations→catalog_items", "suggested_item_id"),
      f("suggested_variant", "المتغير/الباقة المقترحة", "", "product_recommendations→item_variants", "suggested_variant_id"),
      f("price", "السعر", "السعر قبل العرض", "product_recommendations", "price", "money"),
      f("offer_price", "سعر العرض", "", "product_recommendations", "offer_price", "money"),
      f("discount", "مقدار الخصم", "", "product_recommendations", "discount"),
      f("conditions", "شروط العرض", "", "product_recommendations", "conditions", "long_text"),
      f("eligibility", "شروط الاستحقاق", "", "product_recommendations", "eligibility", "long_text"),
      f("limits", "الكمية أو الحدود", "", "product_recommendations", "limits"),
      f("dates", "تاريخ البداية والنهاية", "", "product_recommendations", "starts_at, ends_at", "date"),
      f("compatibility", "شروط التوافق", "", "product_recommendations", "compatibility", "long_text"),
      f("display_conditions", "شروط ظهور العرض", "", "product_recommendations", "display_conditions", "long_text"),
      f("priority", "الأولوية", "", "product_recommendations", "priority", "number"),
    ] },
  { id: "policy", name: "سياسات الحساب", description: "محتوى سياسة موجودة لنوع الحساب (entity_id = policy_id)", entity: "policy", access: "workspace", selectors: ["by_id"], systems: BOTH, index: null,
    defaults: ["content"], fields: [
      f("content", "نص السياسة", "المحتوى الكامل", "account_policies", "content", "long_text"),
      f("updated_at", "آخر تحديث", "", "account_policies", "updated_at", "date"),
    ] },
  { id: "catalog", name: "قائمة العناصر", description: "أسماء وأسعار العناصر النشطة عندما لا يُحدد العميل عنصرًا", entity: "catalog", access: "workspace", selectors: ["all_relevant"], systems: BOTH, index: null,
    defaults: ["items_list"], fields: [f("items_list", "العناصر المتاحة وأسعارها", "", "catalog_items", "name, price", "list")] },
  { id: "business", name: "بيانات النشاط", description: "اسم النشاط وقناة المحادثة", entity: "business", access: "workspace", selectors: ["current"], systems: BOTH, index: null,
    defaults: ["name"], fields: [f("name", "اسم النشاط", "", "workspaces", "name"), f("channels", "قناة المحادثة الحالية", "", "conversations", "channel")] },
  { id: "interaction", name: "حالة التفاعل", description: "هل حُولت المحادثة لموظف وآخر قرار", entity: "interaction", access: "conversation_customer", selectors: ["latest"], systems: BOTH, index: null,
    defaults: ["handed_over"], fields: [f("handed_over", "هل حُولت لموظف", "", "conversations", "status, auto_reply_paused"), f("staff_follow_up", "حالة المحادثة", "", "conversations", "status"), f("last_decision", "آخر قرار", "", "guidance_decisions", "decision")] },
  { id: "operations", name: "العمليات المتاحة", description: "ما يستطيع النظام تنفيذه فعليًا", entity: "operation", access: "system", selectors: ["current"], systems: BOTH, index: null,
    defaults: ["supported_operations"], fields: [f("supported_operations", "العمليات المتاحة", "", "code", "CAPABILITIES")] },
  { id: "reply_style", name: "أسلوب ونبرة الرد", description: "يُرسل تلقائيًا للمرحلة الثانية", entity: "style", access: "workspace", selectors: ["current"], systems: BOTH, index: null, auto: true,
    defaults: [], fields: [f("tone", "النبرة", "", "system_settings", "ai_tone"), f("dialect", "اللهجة", "", "system_settings", "ai_language"), f("instructions", "تعليمات الأسلوب", "", "system_settings", "ai_instructions", "long_text")] },
  { id: "current_message", name: "رسالة العميل الحالية", description: "تُرسل تلقائيًا", entity: "message", access: "conversation_customer", selectors: ["current"], systems: BOTH, index: null, auto: true,
    defaults: [], fields: [f("text", "نص الرسالة", "", "messages", "body")] },
  { id: "conversation_history", name: "سجل المحادثة", description: "يُرسل تلقائيًا كسياق فقط — ليس مصدرًا للحقائق", entity: "conversation", access: "conversation_customer", selectors: ["latest"], systems: BOTH, index: null, auto: true,
    defaults: [], fields: [f("messages", "الرسائل السابقة", "", "messages", "direction, body")] },
  { id: "decision_rules", name: "قواعد القرار والتصعيد", description: "تُرسل تلقائيًا", entity: "rule", access: "system", selectors: ["current"], systems: BOTH, index: null, auto: true,
    defaults: [], fields: [f("rules", "القواعد", "", "code", "STATIC_RULES", "list")] },
];

const SOURCE_ALIASES: Record<string, string> = { product_guidance: "guidance", general_guidance: "guidance", offers: "recommendation", policies: "policy", product_variant: "variant" };
const SELECTOR_ALIASES: Record<string, Selector> = { current_customer: "current", latest_order: "latest", active_orders: "active", order_by_id: "by_id" };

export function findSource(id: string) { return DATA_REGISTRY.find((s) => s.id === (SOURCE_ALIASES[id] ?? id)) ?? null; }
export function sourceFields(s: RegistrySource) { return s.fields; }
export function registryStats() {
  const fields = DATA_REGISTRY.flatMap(sourceFields);
  return { sources: DATA_REGISTRY.length, fields: fields.length, indexes: OFFICIAL_INDEXES.length };
}

/** Structural self-check: unique ids, every field mapped to a table + column, policies tied to one account type. */
export function registryIssues(): string[] {
  const out: string[] = [];
  const ids = DATA_REGISTRY.map((s) => s.id);
  if (new Set(ids).size !== ids.length) out.push("معرف مصدر مكرر");
  for (const s of DATA_REGISTRY) {
    const fids = s.fields.map((x) => x.id);
    if (new Set(fids).size !== fids.length) out.push(`${s.id}: معرف خانة مكرر`);
    for (const x of s.fields) if (!x.table || !x.column) out.push(`${s.id}.${x.id}: بدون مصدر فعلي`);
    for (const d of s.defaults) if (!fids.includes(d)) out.push(`${s.id}: خانة افتراضية غير موجودة ${d}`);
    if (fids.some((x) => x.startsWith(CUSTOM_PREFIX))) out.push(`${s.id}: خانة مدمجة تبدأ بـ ${CUSTOM_PREFIX}`);
  }
  return out;
}

// ---------- Runtime index context (ids + definitions only) ----------
export interface CustomField { id: string; scope: FieldScope; key: string; label: string; description: string | null; data_type: string; active: boolean }
export interface IndexCard { id: string; title: string | null; description: string | null; kind: string; item_ids: string[]; situations: string[]; priority: number; active: boolean; components: string[] }
export interface IndexContext {
  system: AccountType;
  items: { id: string; name: string }[];
  variants: { id: string; item_id: string; name: string; option_type: string | null; active: boolean }[];
  cards: IndexCard[];
  customFields: CustomField[];
  recTypes: { key: string; name: string; description: string | null; category: string; use_cases: string | null; active: boolean; item_ids: string[] }[];
  offers: { id: string; name?: string; type_key: string; base_item_id: string; active: boolean }[];
  /** Policy rows that exist for this account (content never included). */
  policies: { key: string; title?: string; active: boolean }[];
  hasCustomer: boolean;
}

const fieldView = (x: RegistryField) => ({ field_id: x.id, name: x.name, ...(x.description ? { description: x.description } : {}), type: x.type });
const customView = (c: CustomField) => ({ field_id: customFieldId(c.key), name: c.label, ...(c.description ? { description: c.description } : {}), type: c.data_type });
const src = (id: string) => {
  const source = DATA_REGISTRY.find((s) => s.id === id);
  if (!source) throw new Error(`Unknown registry source: ${id}`);
  return source;
};
function allowedFields(s: RegistrySource, ctx: Pick<IndexContext, "customFields">, onlyActive = true) {
  return [...s.fields.map(fieldView), ...(s.dynamicScope ? ctx.customFields.filter((c) => c.scope === s.dynamicScope && (!onlyActive || c.active)).map(customView) : [])];
}
const allowedFor = (system: AccountType) => DATA_REGISTRY.filter((s) => s.systems.includes(system) && !s.auto);

/** Stage 1 input: the 11 official indexes + policy existence for this account type. Contains no stored values. */
export function buildStageOneIndex(ctx: IndexContext) {
  const recFields = allowedFields(src("recommendation"), ctx);
  return {
    account_type: ctx.system === "ecommerce" ? "products" : "services",
    indexes: {
      items: ctx.items.map((i) => ({ item_id: i.id, name: i.name })),
      item_fields: allowedFields(src("product"), ctx),
      cards: ctx.cards.filter((c) => c.active).map((c) => ({ card_id: c.id, title: c.title || c.situations[0] || "بطاقة توجيه", ...(c.description ? { description: c.description } : {}),
        type: c.kind === "action" ? "فعل من العميل" : "نية العميل", scope: c.item_ids.length ? "خاصة" : "عامة", item_ids: c.item_ids, situations: c.situations, priority: c.priority, status: "active", components: c.components })),
      card_components: CARD_COMPONENTS.map((x) => ({ component_id: x.id, name: x.name, description: x.description, purpose: CARD_COMPONENT_PURPOSE[x.id] ?? "" })),
      variants: ctx.variants.filter((v) => v.active).map((v) => ({ variant_id: v.id, item_id: v.item_id, name: v.name, ...(v.option_type ? { type: v.option_type } : {}), status: "active" })),
      variant_fields: allowedFields(src("variant"), ctx),
      customer_fields: ctx.hasCustomer ? allowedFields(src("customer"), ctx) : [],
      order_fields: ctx.hasCustomer ? allowedFields(src("order"), ctx) : [],
      data_sources: allowedFor(ctx.system).filter((s) => ctx.hasCustomer || s.access !== "conversation_customer" || s.id === "interaction").map((s) => ({
        source_id: s.id, name: s.name, description: s.description, selectors: s.selectors,
        ...(s.index ? { fields_index: s.index } : s.id === "policy" ? { fields: s.fields.map(fieldView), policy_ids: "see policies" } : { fields: s.fields.map(fieldView) }),
      })),
      recommendation_types: ctx.recTypes.filter((t) => t.active).map((t) => ({ recommendation_type_id: t.key, name: t.name, ...(t.description ? { description: t.description } : {}), category: t.category, ...(t.use_cases ? { use_cases: t.use_cases } : {}), available_for_items: t.item_ids })),
      recommendation_fields: recFields,
    },
    offers: ctx.offers.filter((o) => o.active).map((o) => ({ offer_id: o.id, name: o.name ?? o.id, type_id: o.type_key, item_id: o.base_item_id || null })),
    policies: policiesFor(ctx.system).map((p) => {
      const row = ctx.policies.find((x) => x.key === p.key);
      return { policy_id: p.key, name: row?.title || p.name, description: p.description, type: p.type, exists: !!row, active: !!row?.active };
    }),
  };
}

export interface DataRequest { request_id: string; source_id: string; field_ids: string[]; entity_type: EntityType; entity_id: string | null; type_id?: string | null; selector: Selector; reason: string; required: boolean }
export interface DataPlan { intent: string | null; item_id: string | null; data_requests: DataRequest[]; clarification_required: boolean; missing: string[] }
export type RetrievalStatus = "success" | "not_found" | "inactive" | "unauthorized" | "ambiguous" | "stale" | "error";
export interface RejectedRequest { request_id: string; source_id: string; reason: string; status?: RetrievalStatus }

const sameTitle = (a: string, b: string | null) => !!b && !!normalizeSituation(a) && normalizeSituation(a) === normalizeSituation(b);

/** Validates raw Stage 1 output against the registry and this account's ids. Unknown/foreign/inactive ids are rejected, never "fixed". */
export function validatePlan(raw: unknown, ctx: IndexContext): { plan: DataPlan; rejected: RejectedRequest[] } {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const items = new Set(ctx.items.map((x) => x.id));
  const itemId = typeof o["item_id"] === "string" && items.has(o["item_id"]) ? o["item_id"] : null;
  const rejected: RejectedRequest[] = [];
  const out: DataRequest[] = [];
  const reqs = Array.isArray(o["data_requests"]) ? o["data_requests"] : [];
  reqs.forEach((r, i): void => {
    const x = r && typeof r === "object" ? r as Record<string, unknown> : {};
    const request_id = typeof x["request_id"] === "string" && x["request_id"] ? x["request_id"].slice(0, 40) : `req_${i + 1}`;
    const rawSource = String(x["source_id"] ?? "");
    const reject = (reason: string, status: RetrievalStatus = "not_found"): void => { rejected.push({ request_id, source_id: rawSource, reason, status }); };
    const s = findSource(rawSource);
    if (!s) return reject("مصدر غير مسجل في الفهرس");
    if (s.auto) return reject("يُرسل تلقائيًا ولا يُطلب");
    if (!s.systems.includes(ctx.system)) return reject("غير مسموح لنوع الحساب", "unauthorized");
    if (s.access === "conversation_customer" && !ctx.hasCustomer && s.id !== "interaction") return reject("لا يوجد عميل مرتبط بالمحادثة", "not_found");
    const asked = Array.isArray(x["field_ids"]) ? [...new Set(x["field_ids"].map(String))] : [];
    const active = new Set(allowedFields(s, ctx).map((fl) => fl.field_id));
    const all = new Set(allowedFields(s, ctx, false).map((fl) => fl.field_id));
    const unknown = asked.filter((id) => !all.has(id));
    if (unknown.length) return reject(`خانات غير موجودة في الفهرس: ${unknown.join(", ")}`);
    const off = asked.filter((id) => !active.has(id));
    if (off.length) return reject(`خانات غير نشطة: ${off.join(", ")}`, "inactive");
    const field_ids = s.id === "guidance" ? CARD_COMPONENTS.map((f) => f.id) : s.id === "policy" ? ["content", "updated_at"] : asked.length ? asked : s.defaults;
    const rawSel = String(x["selector"] ?? "");
    const sel = (SELECTOR_ALIASES[rawSel] ?? rawSel) as Selector;
    const selector = s.selectors.includes(sel) ? sel : s.selectors[0];
    if (!selector) return reject("مصدر بلا محدد استرجاع");
    let entity_id = typeof x["entity_id"] === "string" && x["entity_id"] ? x["entity_id"].trim() : typeof x["entity_title"] === "string" ? x["entity_title"].trim() : null;
    let type_id: string | null = null;
    switch (s.id) {
      case "product":
        entity_id = entity_id ?? itemId;
        if (!entity_id || !items.has(entity_id)) return reject("منتج/خدمة غير معروفة لهذا الحساب");
        break;
      case "variant":
        if (selector === "by_id") {
          const v = ctx.variants.find((q) => q.id === entity_id);
          if (!v) return reject("متغير غير معروف لهذا الحساب");
          if (!v.active || !items.has(v.item_id)) return reject("المتغير غير نشط", "inactive");
        } else {
          entity_id = entity_id && items.has(entity_id) ? entity_id : itemId;
          if (!entity_id) return reject("لم يُحدد العنصر لجلب متغيراته");
        }
        break;
      case "guidance": {
        // id → exact title → normalized title (spacing, hamza, ta marbuta, diacritics); duplicates are ambiguous.
        const exact = ctx.cards.filter((q) => q.title?.trim() === entity_id);
        const matches = exact.length ? exact : ctx.cards.filter((q) => !!q.title && sameTitle(q.title, entity_id));
        const c = ctx.cards.find((q) => q.id === entity_id) ?? (matches.length === 1 ? matches[0] : undefined);
        if (!c && matches.length > 1) return reject("عنوان بطاقة مكرر — اطلب المعرف المحدد", "ambiguous");
        if (!c) return reject("بطاقة غير معروفة لهذا الحساب");
        if (!c.active) return reject("البطاقة غير نشطة", "inactive");
        entity_id = c.id;
        break;
      }
      case "recommendation":
        if (selector === "by_id") {
          const of = ctx.offers.find((q) => q.id === entity_id);
          if (!of) return reject("عرض غير معروف لهذا الحساب");
          if (!of.active) return reject("العرض غير نشط", "inactive");
        } else {
          entity_id = entity_id && items.has(entity_id) ? entity_id : itemId;
          if (!entity_id) return reject("لم يُحدد العنصر الأساسي للعرض");
          const t = typeof x["type_id"] === "string" && x["type_id"] ? x["type_id"] : null;
          if (t) {
            const def = ctx.recTypes.find((q) => q.key === t);
            if (!def) return reject("نوع عرض غير معروف");
            if (!def.active) return reject("نوع العرض غير نشط", "inactive");
            type_id = t;
          }
        }
        break;
      case "policy": {
        const exactRows = ctx.policies.filter((p) => p.title?.trim() === entity_id);
        const rows = exactRows.length ? exactRows : ctx.policies.filter((p) => !!p.title && sameTitle(p.title, entity_id));
        if (rows.length > 1) return reject("عنوان سياسة مكرر — اطلب المعرف المحدد", "ambiguous");
        const named = policiesFor(ctx.system).find((p) => p.name === entity_id) ?? policiesFor(ctx.system).find((p) => sameTitle(p.name, entity_id));
        entity_id = rows[0]?.key ?? named?.key ?? entity_id;
        const def = POLICY_DEFS.find((p) => p.key === entity_id);
        if (!def) return reject("سياسة غير معرفة");
        if (def.system !== ctx.system) return reject("هذه السياسة غير متاحة لنوع الحساب", "unauthorized");
        break;
      }
      case "order":
        if (selector === "by_id" && !entity_id) return reject("order_by_id بدون رقم طلب");
        if (selector !== "by_id") entity_id = null;
        break;
      default: entity_id = null;
    }
    out.push({ request_id, source_id: s.id, field_ids, entity_type: s.entity, entity_id, ...(type_id ? { type_id } : {}), selector, reason: String(x["reason"] ?? "").slice(0, 200), required: x["required"] !== false });
  });
  return { plan: { intent: typeof o["intent"] === "string" ? o["intent"].slice(0, 80) : null, item_id: itemId, data_requests: out,
    clarification_required: o["clarification_required"] === true, missing: Array.isArray(o["missing"]) ? o["missing"].map(String).slice(0, 10) : [] }, rejected };
}

export interface RetrievedData { request_id: string; source_id: string; field_ids: string[]; entity_id: string | null; status: RetrievalStatus; content: Record<string, unknown> | null; updated_at: string | null; note?: string | undefined }

/** Rejected requests become explicit statuses for stage 2 (never silently dropped, never filled). */
export function rejectedAsRetrieved(rejected: RejectedRequest[]): RetrievedData[] {
  return rejected.map((r) => ({ request_id: r.request_id, source_id: r.source_id, field_ids: [], entity_id: null, status: r.status ?? "not_found", content: null, updated_at: null, note: r.reason }));
}

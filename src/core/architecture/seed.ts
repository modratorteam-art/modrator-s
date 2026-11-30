/** Initial (draft) auto-reply architecture A→U. Pure data: every code is its own record, nothing merged. */
export type SeedStage = { code: string; name: string; description: string };
export type SeedPath = { code: string; stage: string; name: string; target: string };
export type SeedLine = { code: string; stage: string; path: string; name: string };
export type SeedNode = { code: string; stage: string; path?: string; line?: string; name: string; type: string; exec: "AI" | "Code" | "Both" | "Manual" };
export type SeedSource = { code: string; name: string; type: "database" | "context" | "message" | "api"; location: string };
export type SeedField = { code: string; name: string; category: "product_data" | "variant_data"; dataType: string; line: string; source: string };
export type SeedConnection = { from: string; to: string; type: "direct" | "conditional"; label?: string | undefined };

export const SEED_STAGES: SeedStage[] = [
  { code: "A", name: "تحديد النية", description: "استخراج نية واحدة من 7 نيات" },
  { code: "B", name: "تقسيم النيات", description: "أربعة مسارات مستقلة" },
  { code: "C", name: "توزيع المسار الأول", description: "استفسارات جديدة وشراء" },
  { code: "D", name: "توزيع المسار الثاني", description: "الطلبات السابقة" },
  { code: "E", name: "الشكوى", description: "مسار مباشر إلى K01" },
  { code: "F", name: "غير محدد النية", description: "مسار مباشر إلى K01" },
  { code: "G", name: "استخراج البيانات", description: "تجميع البيانات من مصادرها" },
  { code: "H", name: "تكوين المخرجات", description: "تجهيز حزم المخرجات" },
  { code: "K", name: "اتخاذ القرار", description: "قرار بدون إجراء أو بتنفيذ إجراء ثم الصياغة" },
  { code: "U", name: "إرسال الرد وتحديث المحادثة", description: "الإرسال وحفظ السياق" },
];

export const SEED_PATHS: SeedPath[] = [
  { code: "B01", stage: "B", name: "مسار الاستفسارات الجديدة والشراء الجديد", target: "C01" },
  { code: "B02", stage: "B", name: "مسار الطلبات السابقة", target: "D01" },
  { code: "B03", stage: "B", name: "مسار الشكوى", target: "E01" },
  { code: "B04", stage: "B", name: "مسار النية غير المحددة", target: "F01" },
];

export const SEED_LINES: SeedLine[] = [
  { code: "C02", stage: "C", path: "B01", name: "خط معلومات المنتج" },
  { code: "C10", stage: "C", path: "B01", name: "خط معلومات الشحن والتوصيل" },
  { code: "C14", stage: "C", path: "B01", name: "خط قرار الشراء وكتابة البيانات" },
  { code: "D02", stage: "D", path: "B02", name: "خط متابعة الطلب" },
  { code: "D07", stage: "D", path: "B02", name: "خط تعديل الطلب" },
  { code: "D12", stage: "D", path: "B02", name: "خط إلغاء الطلب" },
];

const n = (code: string, name: string, type: string, exec: SeedNode["exec"], extra: Partial<SeedNode> = {}): SeedNode =>
  ({ code, stage: code[0]!, name, type, exec, ...extra });
const ln = (line: string, path: string, items: [string, string][], type = "استخراج", exec: SeedNode["exec"] = "Both") =>
  items.map(([c, name]) => n(c, name, type, exec, { line, path }));

export const SEED_NODES: SeedNode[] = [
  n("A01", "استقبال رسالة العميل", "بداية", "Code"),
  n("A02", "تحديد النية", "AI", "AI"),
  n("A03", "اختيار نية واحدة", "قرار", "Code"),
  n("C01", "تحديد خط التعامل", "توجيه", "Both", { path: "B01" }),
  ...ln("C02", "B01", [["C03", "استفسار السعر"], ["C04", "طلب الصور"], ["C05", "استفسار المواصفات"], ["C06", "استفسار المتغيرات"], ["C07", "صور المتغير"], ["C08", "نوع المتغير"], ["C09", "سعر المتغير"]]),
  ...ln("C10", "B01", [["C11", "سياسة الشحن"], ["C12", "سياسة الاسترجاع"], ["C13", "مدة التوصيل"]]),
  ...ln("C14", "B01", [["C15", "تحديد المنتج"], ["C16", "تحديد المتغير"], ["C17", "تحديد الكمية"], ["C18", "جمع بيانات العميل"], ["C19", "اسم العميل"], ["C20", "رقم الهاتف"], ["C21", "العنوان"]]),
  n("D01", "تحديد خط الطلب السابق", "توجيه", "Both", { path: "B02" }),
  ...ln("D02", "B02", [["D03", "تحديد الطلب المطلوب"], ["D04", "جلب حالة الطلب"], ["D05", "جلب تفاصيل الطلب"], ["D06", "جلب تفاصيل الشحن"]]),
  ...ln("D07", "B02", [["D08", "تحديد الطلب المراد تعديله"], ["D09", "تحديد التعديل المطلوب"], ["D10", "تحديد بيانات التعديل"], ["D11", "التحقق من إمكانية التعديل"]]),
  ...ln("D12", "B02", [["D13", "تحديد الطلب المراد إلغاؤه"], ["D14", "جلب حالة الطلب"], ["D15", "التحقق من إمكانية الإلغاء"]]),
  n("E01", "استقبال نية الشكوى", "بداية", "Code", { path: "B03" }),
  n("E02", "تحديد مسار الشكوى", "توجيه", "Both", { path: "B03" }),
  n("E03", "إحالة الشكوى لخدمة العملاء", "تنفيذ", "Code", { path: "B03" }),
  n("E04", "تجهيز إشعار الإحالة", "صياغة", "Code", { path: "B03" }),
  n("F01", "استقبال النية غير المحددة", "بداية", "Code", { path: "B04" }),
  n("F02", "تحديد مسار الاستيضاح", "توجيه", "Both", { path: "B04" }),
  n("F03", "تجهيز سؤال توضيحي", "صياغة", "AI", { path: "B04" }),
  n("G01", "استقبال الخط المحدد", "بداية", "Code"),
  n("G02", "تحديد استخراجات الخط", "قرار", "Code"),
  n("G03", "استخراج بيانات المحادثة", "استخراج", "Code"),
  n("G04", "جلب البيانات من الموقع", "استخراج", "Code"),
  n("G05", "جلب البيانات من قاعدة البيانات", "استخراج", "Code"),
  n("G06", "استخراج بيانات الرسالة والسياق", "استخراج", "AI"),
  n("G07", "استخراج بيانات المنتجات", "استخراج", "Code"),
  n("G08", "استخراج بيانات العميل والطلبات", "استخراج", "Code"),
  n("G09", "تجميع البيانات المستخرجة", "تنفيذ", "Code"),
  n("G10", "تسليم البيانات للمرحلة التالية", "نهاية", "Code"),
  n("H01", "استقبال البيانات المستخرجة", "بداية", "Code"),
  n("H02", "تحديد نوع المخرجات", "قرار", "Code"),
  n("H03", "مخرجات معلومات المنتج", "تنفيذ", "Code"),
  n("H04", "مخرجات الشحن والتوصيل", "تنفيذ", "Code"),
  n("H05", "مخرجات الشراء", "تنفيذ", "Code"),
  n("H06", "مخرجات متابعة الطلب", "تنفيذ", "Code"),
  n("H07", "مخرجات تعديل الطلب", "تنفيذ", "Code"),
  n("H08", "مخرجات إلغاء الطلب", "تنفيذ", "Code"),
  n("H09", "تجهيز بيانات الرد", "تنفيذ", "Code"),
  n("H10", "تسليم المخرجات لاتخاذ القرار", "نهاية", "Code"),
  n("K01", "استقبال المخرجات أو المسار المباشر", "بداية", "Code"),
  n("K02", "تحديد القرار المطلوب", "AI", "AI"),
  n("K03", "تحديد هل يحتاج القرار إلى إجراء", "قرار", "Both"),
  n("K04", "قرار إرسال رد فقط", "قرار", "Code"),
  n("K05", "تحديد الإجراء المطلوب", "قرار", "Both"),
  n("K06", "تجهيز بيانات صياغة الرد (مسار بدون إجراء)", "تنفيذ", "Code"),
  n("K07", "تحديد نوع الإجراء", "توجيه", "Code"),
  n("K08", "تنفيذ إنشاء الطلب", "تنفيذ", "Code"),
  n("K09", "تنفيذ تعديل الطلب", "تنفيذ", "Code"),
  n("K10", "تنفيذ إلغاء الطلب", "تنفيذ", "Code"),
  n("K11", "إحالة الشكوى لخدمة العملاء", "تنفيذ", "Code"),
  n("K12", "نتيجة إنشاء الطلب", "تحديث", "Code"),
  n("K13", "نتيجة تعديل الطلب", "تحديث", "Code"),
  n("K14", "نتيجة إلغاء الطلب", "تحديث", "Code"),
  n("K15", "نتيجة إحالة الشكوى", "تحديث", "Code"),
  n("K16", "تجهيز بيانات صياغة الرد (مسار وجود إجراء)", "تنفيذ", "Code"),
  n("K17", "صياغة الرد النهائي", "صياغة", "AI"),
  n("U01", "استقبال الرد النهائي", "بداية", "Code"),
  n("U02", "إرسال الرد إلى Meta", "إرسال", "Code"),
  n("U03", "التحقق من نتيجة الإرسال", "قرار", "Code"),
  n("U04", "تحديث سجل المحادثة", "تحديث", "Code"),
  n("U05", "حفظ آخر نية", "تحديث", "Code"),
  n("U06", "حفظ آخر مسار", "تحديث", "Code"),
  n("U07", "حفظ البيانات المؤكدة", "تحديث", "Code"),
  n("U08", "حفظ الإجراء المنفذ", "تحديث", "Code"),
  n("U09", "حفظ نتيجة الإجراء", "تحديث", "Code"),
  n("U10", "حفظ آخر رد", "تحديث", "Code"),
  n("U11", "حفظ البيانات المطلوبة لاحقًا", "تحديث", "Code"),
  n("U12", "تجهيز سياق الرسالة القادمة", "نهاية", "Code"),
];

export const SEED_SOURCES: SeedSource[] = [
  { code: "G11", name: "رسالة العميل الحالية", type: "message", location: "messages" },
  { code: "G12", name: "سياق المحادثة", type: "context", location: "conversations / messages" },
  { code: "G13", name: "قاعدة بيانات المنتجات", type: "database", location: "catalog_items" },
  { code: "G14", name: "قاعدة بيانات المتغيرات والأسعار", type: "database", location: "item_variants" },
  { code: "G15", name: "قاعدة بيانات سياسات الشحن والاسترجاع", type: "database", location: "item_knowledge" },
  { code: "G16", name: "قاعدة بيانات العملاء", type: "database", location: "customers" },
  { code: "G17", name: "قاعدة بيانات الطلبات", type: "database", location: "orders / order_items" },
  { code: "G18", name: "قاعدة بيانات حالات الطلبات والشحن", type: "database", location: "orders.status" },
];

const pf = (code: string, name: string, dataType: string): SeedField => ({ code, name, category: "product_data", dataType, line: "C02", source: "G13" });
const vf = (code: string, name: string, dataType: string): SeedField => ({ code, name, category: "variant_data", dataType, line: "C14", source: "G14" });
export const SEED_FIELDS: SeedField[] = [
  pf("C22", "اسم المنتج ومعرفه", "text"), pf("C23", "السعر", "number"), pf("C24", "الصور", "array"),
  pf("C25", "المواصفات", "text"), pf("C26", "التوفر", "boolean"), pf("C27", "المتغيرات", "array"),
  vf("C28", "معرف المتغير", "text"), vf("C29", "نوع المتغير", "enum"), vf("C30", "قيمة المتغير", "text"),
  vf("C31", "سعر المتغير", "number"), vf("C32", "صورة المتغير", "text"), vf("C33", "نوع البيع", "enum"), vf("C34", "نوع الدفع", "enum"),
];

/** Which nodes read which data fields (source_type = data_field). */
export const SEED_FIELD_CONSUMERS: Record<string, string[]> = {
  C03: ["C22", "C23"], C04: ["C22", "C24"], C05: ["C22", "C25", "C26"], C06: ["C27", "C28", "C29", "C30"],
  C07: ["C32"], C08: ["C29"], C09: ["C31"], G07: ["C22", "C23", "C24", "C25", "C26", "C27", "C28", "C29", "C30", "C31", "C32", "C33", "C34"],
  C15: ["C22"], C16: ["C28", "C29", "C30"],
};
export const SEED_FIELD_PRODUCERS: Record<string, string[]> = {
  H03: ["C22", "C23", "C24", "C25", "C26", "C27"], H05: ["C22", "C28", "C31", "C33", "C34"],
};
export const SEED_NODE_SOURCES: Record<string, string[]> = {
  A01: ["G11"], G03: ["G12"], G06: ["G11", "G12"], G07: ["G13", "G14"], G05: ["G15"], G08: ["G16", "G17", "G18"],
  D04: ["G18"], D05: ["G17"], D06: ["G18"], D14: ["G18"],
};

const d = (from: string, to: string, label?: string): SeedConnection => ({ from, to, type: "direct", label });
const c = (from: string, to: string, label: string): SeedConnection => ({ from, to, type: "conditional", label });
const chain = (codes: string[]) => codes.slice(1).map((to, i) => d(codes[i]!, to));
const range = (p: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${p}${String(a + i).padStart(2, "0")}`);

export const SEED_CONNECTIONS: SeedConnection[] = [
  ...chain(["A01", "A02", "A03"]),
  c("A03", "C01", "B01 استفسار جديد/شراء"), c("A03", "D01", "B02 طلب سابق"), c("A03", "E01", "B03 شكوى"), c("A03", "F01", "B04 غير محدد"),
  ...range("C", 3, 9).map((x) => c("C01", x, "C02 معلومات المنتج")),
  ...range("C", 11, 13).map((x) => c("C01", x, "C10 الشحن والتوصيل")),
  c("C01", "C15", "C14 قرار الشراء"), ...chain(range("C", 15, 21)),
  ...[...range("C", 3, 9), ...range("C", 11, 13), "C21"].map((x) => d(x, "G01")),
  c("D01", "D03", "D02 متابعة"), ...chain(range("D", 3, 6)),
  c("D01", "D08", "D07 تعديل"), ...chain(range("D", 8, 11)),
  c("D01", "D13", "D12 إلغاء"), ...chain(range("D", 13, 15)),
  d("D06", "G01"), d("D11", "G01"), d("D15", "G01"),
  ...chain(range("E", 1, 4)), d("E04", "K01", "مسار مباشر يتجاوز G وH"),
  ...chain(range("F", 1, 3)), d("F03", "K01", "مسار مباشر يتجاوز G وH"),
  d("G01", "G02"), ...range("G", 3, 8).map((x) => d("G02", x)), ...range("G", 3, 8).map((x) => d(x, "G09")), d("G09", "G10"),
  d("G10", "H01"), d("H01", "H02"), ...range("H", 3, 8).map((x) => c("H02", x, x)), ...range("H", 3, 8).map((x) => d(x, "H09")), d("H09", "H10"),
  d("H10", "K01"), d("K01", "K02"), d("K02", "K03"),
  c("K03", "K04", "لا - بدون إجراء"), d("K04", "K06"),
  c("K03", "K05", "نعم - تنفيذ إجراء"), d("K05", "K07"),
  c("K07", "K08", "إنشاء طلب"), c("K07", "K09", "تعديل طلب"), c("K07", "K10", "إلغاء طلب"), c("K07", "K11", "إحالة شكوى"),
  d("K08", "K12"), d("K09", "K13"), d("K10", "K14"), d("K11", "K15"),
  d("K12", "K16"), d("K13", "K16"), d("K14", "K16"), d("K15", "K16"),
  d("K06", "K17"), d("K16", "K17"), d("K17", "U01"),
  ...chain(range("U", 1, 12)),
];

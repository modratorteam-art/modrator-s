// Pure description of the 7-stage reply engine, derived from the stage constants so the page always matches the code.
import { STAGE1_ELEMENTS, STAGE1_PROMPT } from "./stage1";
import { ALLOWED_DECISIONS, STAGE4_PROMPT } from "./stage4";
import { STAGE6_PROMPT } from "./stage6";
import { STAGE7_STATE_KEYS } from "./stage7";

export const ARCHITECTURE_VERSION = "2026-11-27.1";

export interface ReplyStage {
  n: number; title: string; ai: boolean;
  philosophy: string; inputs: string[]; outputs: string[]; format: string;
  defaultPrompt?: string;
}

const json = (v: unknown) => JSON.stringify(v, null, 2);
const STAGE4_FIELDS: [string, string][] = [
  ["situation_summary", "فهم موقف العميل"],
  ["decisions", "القرارات المختارة من القائمة المسموحة حصريًا"],
  ["decision_details", "تفاصيل القرارات (المطلوب والغرض لكل قرار)"],
  ["decision_order", "ترتيب القرارات وعلاقاتها والشروط بينها"],
  ["required_info", "المعلومات المطلوبة والبيانات الناقصة إن وجدت"],
  ["execution_requirements", "متطلبات التنفيذ البرمجي (الإجراء، المدخلات، الشروط، النتيجة المتوقعة)"],
  ["reasons", "أسباب ومبررات القرارات"],
  ["warnings_and_constraints", "التحذيرات والقيود والتعارضات"],
  ["data_discrepancy", "وجه الخلاف بين البيانات المستخرجة من المحادثه والبيانات المستخرجه من قاعدة البيانات"],
];
const STAGE5_FIELDS: [string, string][] = [
  ["path", "مسار التنفيذ (إجراء برمجي أو تمرير)"],
  ["steps_trace", "خطوات التنفيذ وسجل التتبع"],
  ["executed_decision", "القرار المنفذ"],
  ["execution_status", "حالة التنفيذ (نجح، فشل، جزئي، متوقف)"],
  ["executed_action", "الإجراء المنفذ"],
  ["execution_result", "نتيجة التنفيذ"],
  ["resulting_data", "البيانات الناتجة"],
  ["confirmed", "تأكيد التنفيذ"],
  ["confirmation_note", "ملاحظة التأكيد"],
  ["failure_reason", "سبب الفشل إن وجد"],
  ["next_step", "الخطوة التالية (تسليم، تمرير، استكمال، إعادة محاولة، تصعيد)"],
];
const withKey = (f: [string, string][]) => f.map(([k, l]) => `${l} (${k})`);

export const REPLY_STAGES: ReplyStage[] = [
  { n: 1, title: "فهم وتحليل رسالة العميل", ai: true, defaultPrompt: STAGE1_PROMPT,
    philosophy: "نفهم العميل قبل أي شيء: ماذا يريد، ومن هو، وما حالته، وما المعلومات التي نحتاجها للرد عليه.",
    inputs: ["آخر رسالة من العميل", "سياق آخر 5 رسائل", "آخر حالة محادثة محفوظة (العناصر الـ 17)", "فهرس المعلومات المتاح من صفحة دمج المعلومات (الاسم، المعرف، التصنيف الرئيسي، التصنيف الفرعي)"],
    outputs: STAGE1_ELEMENTS.map(([k, l]) => `${l} (${k})`),
    format: json(Object.fromEntries(STAGE1_ELEMENTS.map(([k, l]) => [k, l]))) },
  { n: 2, title: "استرجاع المعلومات المطلوبة", ai: false,
    philosophy: "نجلب فقط المعلومات التي طلبها الفهم، من صفحة دمج المعلومات النشطة، بلا زيادة ولا تخمين.",
    inputs: ["معرفات المعلومات المطلوبة المستخرجة من المرحلة الأولى (requestedIds)", "سجلات دمج المعلومات النشطة (merge_info_entries) بكافة حقولها: القسم، القسم الفرعي، اسم المعلومة، قيمتها، شروط استخدامها، الأولويات، والمرفقات التنفيذية (attachments)"],
    outputs: ["قائمة السجلات النشطة المسترجعة المطابقة للمعرفات المطلوبة (picked_info)"],
    format: json([{ section_name: "", section_id: "", subsection_name: "", subsection_id: "", info_name: "", info_id: "", info_value: "", use_when: "", do_not_use_when: "", usage_conditions: "", use_with_whom: "", do_not_use_with_whom: "", priority: "", status: "active", source_method: "", updated_at: "" }]) },
  { n: 3, title: "دمج الملف الموحد", ai: false,
    philosophy: "نجمع الفهم والمعلومات المسترجعة في ملف واحد مرتب يكون المرجع الوحيد للقرار.",
    inputs: ["نتيجة المرحلة 1 (العناصر الـ 16)", "قائمة المعلومات المسترجعة من المرحلة 2", "قائمة المنتجات والخدمات النشطة (catalog_items)", "معرف المنتج الحالي للمحادثة (current_item_id)"],
    outputs: ["بيانات المنتج أو الخدمة المطابقة (الجزء_الأول_بيانات_المنتج)", "بيانات المعلومات المسترجعة كاملة مقسمة قسم ← قسم داخلي ← معلومة (الجزء_الثاني_بيانات_صفحة_الدمج)", "بيانات العميل وطلباته المسجلة (بيانات_طلب_العميل)", "عناصر الفهم الـ 16 (نتائج_المرحلة_الأولى)"],
    format: json({
      الجزء_الأول_بيانات_المنتج: [{ "...": "بيانات المنتج كما هي" }],
      الجزء_الثاني_بيانات_صفحة_الدمج: [{ القسم: "", معرف_القسم: "", الأقسام_الداخلية: [{ القسم_الداخلي: "", معرف_القسم_الداخلي: "", المعلومات: [{
        اسم_المعلومة: "", معرف_المعلومة: "", قيمة_المعلومة: "",
        ضوابط_الاستخدام: { متى_تستخدم: "", متى_لا_تستخدم: "", شروط_وضوابط_الاستخدام: "", مع_من_تستخدم: "", مع_من_لا_تستخدم: "" },
        إعدادات_المعلومة: { الأولوية: "", الحالة: "", طريقة_الحصول: "", تاريخ_آخر_تحديث: "" } }] }] }],
      بيانات_طلب_العميل: { "...": "سجل العميل وآخر طلباته" },
      نتائج_المرحلة_الأولى: Object.fromEntries(STAGE1_ELEMENTS.map(([, l]) => [l, ""])),
    }) },
  { n: 4, title: "اتخاذ القرار", ai: true, defaultPrompt: STAGE4_PROMPT,
    philosophy: "نقرر ماذا نفعل مع العميل من قائمة قرارات مسموحة فقط، ونحدد ترتيبها وما ينقصها.",
    inputs: ["الملف الموحد من المرحلة 3", "آخر حالة إجراء وقرار للمحادثة", `قائمة القرارات الـ ${ALLOWED_DECISIONS.length} المسموحة حصريًا (ALLOWED_DECISIONS): ${ALLOWED_DECISIONS.join("، ")}`],
    outputs: withKey(STAGE4_FIELDS),
    format: json({ situation_summary: "", decisions: [ALLOWED_DECISIONS[0]], decision_details: [{ decision: ALLOWED_DECISIONS[0], required: "", purpose: "" }], decision_order: [], required_info: [], execution_requirements: { requires_action: false, action: "", inputs: {}, conditions: [], missing_data: [], expected_result: "" }, reasons: "", warnings_and_constraints: [], data_discrepancy: "لا يوجد" }) },
  { n: 5, title: "تنفيذ القرار", ai: false,
    philosophy: "ننفذ القرارات بالترتيب ونسجل نتيجة كل خطوة كما حدثت فعلًا، ونتوقف عند أول فشل.",
    inputs: ["مخرجات المرحلة 4", "الملف الموحد من المرحلة 3"],
    outputs: withKey(STAGE5_FIELDS),
    format: json({ path: "pass_through", steps_trace: [], executed_decision: "", execution_status: "نجح", executed_action: "", execution_result: "", resulting_data: {}, confirmed: false, confirmation_note: "", failure_reason: "", next_step: "تمرير" }) },
  { n: 6, title: "صياغة الرد النهائي", ai: true, defaultPrompt: STAGE6_PROMPT,
    philosophy: "نكتب ردًا بشريًا واضحًا بنبرة المتجر، مبنيًا فقط على ما تقرر وما نُفّذ.",
    inputs: ["آخر رسالة وسياق المحادثة", "القرارات المتخذة من المرحلة 4", "نتائج التنفيذ الفعلي من المرحلة 5", "نبرة وأسلوب الرد من إعدادات النظام (ToneStyleCard)"],
    outputs: ["نص الرد النهائي الموجه للعميل فقط دون شروح داخلية", "المرفقات التنفيذية (صور وتسجيلات صوتية) التابعة للمعلومات المستخدمة: تُرسل مع الرد كما هي دون قراءتها أو تعديلها (attachments)"],
    format: `"نص الرد الصريح الموجه للعميل"` },
  { n: 7, title: "تحديث حالة المحادثة", ai: false,
    philosophy: "نحفظ ما عرفناه عن العميل حتى تبدأ الرسالة القادمة من حيث انتهينا.",
    inputs: ["نتيجة المرحلة 1", "نتائج المرحلة 5", "الرد النهائي من المرحلة 6", "الحالة السابقة للمحادثة"],
    outputs: [...STAGE7_STATE_KEYS],
    format: json(Object.fromEntries(STAGE7_STATE_KEYS.map((k) => [k, ""]))) },
];

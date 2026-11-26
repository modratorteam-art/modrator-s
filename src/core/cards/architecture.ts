// Describes the existing card-processing pipeline; never supplies replacement AI instructions.
import { INFO_FIELDS } from "./pipeline";

export const CARD_ARCHITECTURE_VERSION = "2026-11-26.1";
export interface CardProcessingStage {
  n: number; title: string; ai: boolean;
  philosophy: string; inputs: string[]; outputs: string[]; format: string;
}
const json = (v: unknown) => JSON.stringify(v, null, 2);
const info = Object.fromEntries(INFO_FIELDS.map((f) => [f, ""]));

export const CARD_PROCESSING_STAGES: CardProcessingStage[] = [
  { n: 1, title: "تسجيل النص الأصلي ونسخة البطاقة", ai: false,
    philosophy: "نحفظ البطاقة ونثبت النص الأصلي ورقم نسختها في سجل المعالجة قبل أي استدعاء للذكاء الاصطناعي، ونرفض تعديل نسخة تغيرت بالفعل.",
    inputs: ["اسم البطاقة ومحتواها الأصلي", "معرف البطاقة والنسخة المتوقعة عند التعديل", "مساحة العمل والنظام وتعليمات المراحل 2 و3 و5 و7 المحفوظة"],
    outputs: ["البطاقة المحفوظة (guidance_cards)", "سجل المعالجة بالنص الأصلي ومعرف البطاقة ونسختها وتاريخ الإنشاء (card_processing_runs)"],
    format: json({ card_id: "", card_version: 1, input_text: "", created_at: "", stage: 1 }) },
  { n: 2, title: "فهم وتحليل المحتوى", ai: true,
    philosophy: "نفهم محتوى البطاقة وفق تعليمات صاحب المتجر المحفوظة بالحرف، ونحفظ الناتج قبل التصنيف. غياب التعليمات يوقف المعالجة ولا يستبدلها بتعليمات افتراضية.",
    inputs: ["النص الأصلي للبطاقة (original_text)", "System Prompt المرحلة 2 المحفوظ لصاحب مساحة العمل والنظام"],
    outputs: ["نتيجة الفهم كما أرجعها الذكاء الاصطناعي (understanding)؛ يحدد شكلها البرومبت المحفوظ"],
    format: json({ understanding: { "…": "حقول الفهم التي تحددها تعليمات المرحلة المحفوظة" } }) },
  { n: 3, title: "تفكيك وتصنيف المحتوى", ai: true,
    philosophy: "نفكك الفهم إلى معلومات مستقلة مع ضوابطها، ونستخدم فهرس الأسماء والمعرفات فقط لطلب المعلومات القديمة المرتبطة دون تقديم قيمها في هذه المرحلة.",
    inputs: ["نتيجة الفهم (understanding)", `الحقول القياسية (structure): ${INFO_FIELDS.join("، ")}`, "فهرس جميع معلومات الدمج في مساحة العمل والنظام دون قيم (index_without_values)", "System Prompt المرحلة 3 المحفوظ"],
    outputs: ["المعلومات الجديدة المصنفة وضوابط استخدامها (new_information / new_info)", "طلبات المعلومات القديمة المرتبطة (related_information_requests)", "النتيجة الأصلية والمعلومات المعدة للتخزين (classified)"],
    format: json({ new_information: [info], related_information_requests: [{ section_id: "", section_name: "", subsection_id: "", subsection_name: "", information_id: "", information_name: "" }] }) },
  { n: 4, title: "تجهيز ملف المطابقة", ai: false,
    philosophy: "نجمع المعلومات الجديدة مع القيم الكاملة للمعلومات القديمة المطابقة لطلبات المرحلة الثالثة فقط. يشمل المصدر السجلات الموجودة في مساحة العمل والنظام دون اشتراط أن تكون نشطة.",
    inputs: ["المعلومات الجديدة وطلبات الاسترجاع من المرحلة 3", "سجلات merge_info_entries المقيدة بمساحة العمل والنظام"],
    outputs: ["ملف المطابقة: المعلومات الجديدة مرقمة والمعلومات القديمة المرتبطة كاملة (match_file)"],
    format: json({ new_info: [{ index: 0, ...info }], related_old_info: [{ id: "", ...info, updated_at: "" }] }) },
  { n: 5, title: "المطابقة وتحديد نوع المعلومة واتخاذ القرار", ai: true,
    philosophy: "نطلب قرارات المطابقة وفق تعليمات صاحب المتجر، ثم نحولها إلى قرارات قابلة للتنفيذ. المعلومة الجديدة المكتملة تُنشأ مباشرة، مع إعادة استخدام القسم المعروف بالاسم أو توليد المعرفات اللازمة؛ الناقصة تُحال للمراجعة.",
    inputs: ["ملف المطابقة (match_file)", "System Prompt المرحلة 5 المحفوظ"],
    outputs: ["قائمة القرارات: create / update / ignore / conflict / review", "معرف الهدف والتغييرات والسبب ونتيجة المطابقة لكل معلومة (decisions)"],
    format: json([{ index: 0, type: "", kind: "create", target_id: null, changes: {}, reason: "", match: "" }]) },
  { n: 6, title: "تنفيذ القرارات والتحقق من النتائج", ai: false,
    philosophy: "نتحقق من القرار ومن ثبات نسخة البطاقة والمعلومة القديمة، وننفذ إنشاء أو تعديل المعلومات أو تسجيل التعارض والمراجعة. نقرأ النتيجة المحفوظة للتحقق ونحفظ نتيجة كل قرار قبل التالي وقبل التلخيص؛ لا نعرض المقترح كأنه نُفذ.",
    inputs: ["قرارات المرحلة 5 والمعلومات الجديدة والقديمة المرتبطة", "نسخة البطاقة الحالية ونسخة التشغيل", "جداول merge_info_entries وmerge_info_issues"],
    outputs: ["نتيجة فعلية لكل قرار مع الحالة والتأكيد والسبب والخطوة التالية (execution)", "المعلومات المحفوظة أو طلبات المراجعة والتعارض المسجلة"],
    format: json([{ index: 0, decision: {}, status: "success | failed | partial | stopped", action: "", result: "", data: {}, verified: false, reason: null, next_step: "" }]) },
  { n: 7, title: "تلخيص وعرض النتيجة", ai: true,
    philosophy: "نلخص ما حدث فعلًا من نتائج التنفيذ المحفوظة، مع اسم وقيمة وقسم المعلومة. نعرض للتاجر ملخصًا بشريًا بالعامية المصرية، ولا ندعي نجاح نتيجة لم يتم التحقق منها.",
    inputs: ["نتائج التنفيذ الفعلية مع المعلومات المرتبطة (execution_results)", "أسلوب العرض الموجه للتاجر (writing_style)", "System Prompt المرحلة 7 المحفوظ"],
    outputs: ["نص التقرير النهائي المحفوظ (report)", "حالة التشغيل done عند وجود تقرير، أو failed مع السبب عند الخطأ؛ نتائج التنفيذ السابقة تبقى محفوظة"],
    format: '"نص التقرير النهائي الموجه لصاحب المتجر"' },
];
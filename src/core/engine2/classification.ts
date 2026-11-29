export interface ClassificationCondition {
  id: string; category: string; label: string; criterion?: string; attachments?: unknown;
}
export const EXTRACTION_RULES: Record<string, string> = {
  customer: 'نوع العميل ليس تصنيفًا حرًا: اختر نص ضابط أو أكثر حرفيًا من classification_conditions بفئة customer فقط وفق معيارها والدليل من المحادثة. افصل الضوابط المتعددة بالفاصل «، ». لا تنشئ نوعًا جديدًا ولا تعتبر التصنيف إثباتًا نهائيًا لتحقق الشرط؛ عند غياب دليل أو ضابط مناسب أخرج «غير محدد».',
  conversation: 'حالة المحادثة ليست وصفًا حرًا: اختر نص ضابط أو أكثر حرفيًا من classification_conditions بفئة conversation (حالة المحادثة) فقط وفق معيارها والدليل. افصل الضوابط المتعددة بالفاصل «، ». عند غياب دليل أو ضابط مناسب أخرج «غير محدد». هذا تصنيف للمحادثة وليس تغييرًا لحالتها الرسمية في السجل.',
  information: 'معايير الحقول: الاستفسار = السؤال الذي يريد العميل إجابته، لا إجابته. المعلومة المطلوبة = الحقيقة المحددة اللازمة للإجابة. المعلومة المقدمة = ما قدمه العميل في رسالته مع نسبته إليه. المعلومات المؤكدة = ما اتفق عليه صراحة في المحادثة مع ذكر قائله ودليله؛ هذا تأكيد محادثة لا إثبات سعر أو حالة طلب أو تنفيذ في السجلات. المعلومات غير المؤكدة = ادعاء أو احتمال أو معلومة متعارضة بلا دليل حاسم مع سبب عدم التأكد. المعلومات الناقصة = بيانات لم يقدمها العميل وتلزم للاستفسار أو الإجراء الحالي فقط، لا كل الحقول الممكنة. لا تحوّل سكوت العميل إلى موافقة؛ لا تعتبر ردًا سابقًا إثباتًا للتنفيذ؛ لا تضع حقيقة مسجلة من الذاكرة. أخرج «غير محدد» للحقل الذي لا دليل عليه. أعد حساب المعلومات الناقصة من الرسالة الحالية ورسائل العميل السابقة: ما قدمه العميل في أي رسالة ليس ناقصًا، وطلب النظام السابق للبيانات ليس دليلاً على أنها ما زالت ناقصة؛ لا تنسخ قائمة نواقص من رد سابق.',
  product_order: 'حقول الطلب تُستخرج من كلام العميل فقط في الرسالة الحالية ورسائله السابقة (مجمعة أو موزعة على عدة رسائل)، وليس من أسئلة النظام أو ردوده: اسم المستلم = الاسم الذي كتبه العميل لنفسه أو للمستلم. رقم الهاتف = الرقم كما كتبه. المحافظة = المحافظة فقط. العنوان التفصيلي = المدينة أو المركز أو القرية أو الشارع بعد المحافظة. الكمية = رقم القطع المطلوب («واحدة» = 1). نوع السعر المطلوب = اسم خيار السعر الذي طلبه العميل أو وافق عليه صراحة (مثل بالقطعة أو جملة)، وإلا «غير محدد». لا تخمن قيمة غير مكتوبة.',
};
import { UNKNOWN, normalizeChoices } from './normalization';
export const CLASSIFIED_FIELD: Record<string, string> = { customer: 'نوع العميل', conversation: 'حالة المحادثة' };
/** Keeps only registered condition labels of the extractor's own category; unapproved values are isolated, never fatal. */
export function normalizeClassification(component: string, values: Record<string, string>, conditions: ClassificationCondition[]): { values: Record<string, string>; rejected: string[] } {
  const field = CLASSIFIED_FIELD[component];
  if (!field) return { values, rejected: [] };
  const value = values[field] ?? UNKNOWN;
  if (value === UNKNOWN) return { values: { ...values, [field]: UNKNOWN }, rejected: [] };
  const r = normalizeChoices(value, conditions.filter(c => c.category === component).map(c => c.label));
  return { values: { ...values, [field]: r.value }, rejected: r.rejected };
}
/** Back-compat: same normalization; returns values only. */
export function validateClassification(component: string, values: Record<string, string>, conditions: ClassificationCondition[]) {
  return normalizeClassification(component, values, conditions).values;
}

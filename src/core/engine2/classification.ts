export interface ClassificationCondition {
  id: string; category: string; label: string; criterion?: string; attachments?: unknown;
}
export const EXTRACTION_RULES: Record<string, string> = {
  customer: 'نوع العميل ليس تصنيفًا حرًا: اختر نص ضابط أو أكثر حرفيًا من classification_conditions بفئة customer فقط وفق معيارها والدليل من المحادثة. افصل الضوابط المتعددة بالفاصل «، ». لا تنشئ نوعًا جديدًا ولا تعتبر التصنيف إثباتًا نهائيًا لتحقق الشرط؛ عند غياب دليل أو ضابط مناسب أخرج «غير محدد».',
  conversation: 'حالة المحادثة ليست وصفًا حرًا: اختر نص ضابط أو أكثر حرفيًا من classification_conditions بفئة conversation (حالة المحادثة) فقط وفق معيارها والدليل. افصل الضوابط المتعددة بالفاصل «، ». عند غياب دليل أو ضابط مناسب أخرج «غير محدد». هذا تصنيف للمحادثة وليس تغييرًا لحالتها الرسمية في السجل.',
  information: 'معايير الحقول: الاستفسار = السؤال الذي يريد العميل إجابته، لا إجابته. المعلومة المطلوبة = الحقيقة المحددة اللازمة للإجابة. المعلومة المقدمة = ما قدمه العميل في رسالته مع نسبته إليه. المعلومات المؤكدة = ما اتفق عليه صراحة في المحادثة مع ذكر قائله ودليله؛ هذا تأكيد محادثة لا إثبات سعر أو حالة طلب أو تنفيذ في السجلات. المعلومات غير المؤكدة = ادعاء أو احتمال أو معلومة متعارضة بلا دليل حاسم مع سبب عدم التأكد. المعلومات الناقصة = بيانات لم يقدمها العميل وتلزم للاستفسار أو الإجراء الحالي فقط، لا كل الحقول الممكنة. لا تحوّل سكوت العميل إلى موافقة؛ لا تعتبر ردًا سابقًا إثباتًا للتنفيذ؛ لا تضع حقيقة مسجلة من الذاكرة. أخرج «غير محدد» للحقل الذي لا دليل عليه.',
};
export function validateClassification(component: string, values: Record<string, string>, conditions: ClassificationCondition[]) {
  const field = component === 'customer' ? 'نوع العميل' : component === 'conversation' ? 'حالة المحادثة' : null;
  if (!field) return values;
  const value = values[field];
  if (value === 'غير محدد') return values;
  const labels = conditions.filter(c => c.category === component).map(c => c.label);
  if (!value || (!labels.includes(value) && value.split('، ').some(v => !labels.includes(v)))) {
    throw new Error(`«${field}» يجب أن يرتبط بضوابط القسم المسجلة أو يكون غير محدد`);
  }
  return values;
}
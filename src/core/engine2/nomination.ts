import { z } from 'zod';

/** Product scope is metadata, never part of the customer trigger used for matching. */
export const informationIndexSchema = z.array(z.object({
  id: z.string(),
  name: z.string(),
  product: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
}));
export type InformationIndex = z.infer<typeof informationIndexSchema>;

export const NOMINATION_RULE = `قواعد مطابقة الترشيح:
رشّح فقط معرّفات من index (بطاقات التوجيه)؛ معرّفات المنتجات والمتغيرات في code_table ليست بطاقات ولا ترشّح أبداً. إذا كانت بيانات الكتالوج (السعر، الوصف، الصور) تكفي للإجابة ولا توجد بطاقة مناسبة فأخرج candidates فارغة [].
ابدأ من customer_request.message ومن الاستفسار والمعلومة المطلوبة والنية والإجراء المستخرج في المرحلة 1. طابق الحاجة الحالية مع name (دافع استخدام البطاقة)، لا مع مجرد تشابه المنتج.
product نطاق تطبيق البطاقة فقط، وليس دليلاً أن العميل طلب محتواها. وجود سعر أو طلب أو منتج في code_table لا ينشئ استفساراً جديداً. السياق يوضح الإحالات والطلبات التي ما زالت قائمة فقط؛ لا تعِد طلباً سابقاً انتهى ولا تخترع طلب صور أو سعر.
إذا طلب العميل صوراً رشح معلومة الصور، ولا ترشح معلومة السعر لمجرد ارتباطها بنفس المنتج. إذا طلب السعر رشح معلومة السعر، ولا ترشح معلومة الصور. إذا طلب الاثنين رشح المعلومتين. بدء الشراء أو كلمة «جملة» ليس طلب صور. السماح بالسعر أثناء إنشاء طلب لا يجعل بطاقة الصور مناسبة.
رشح القواعد الحاكمة العامة فقط عندما تتصل بالحاجة أو الإجراء الحالي. لا تفحص conditions ولا تعتمد البطاقة هنا؛ هذا عمل الفرز في المرحلة 8. لا تستنتج قيمة رد غير موجودة في الفهرس.
لكل ترشيح اكتب reason يوضح الحاجة الحالية التي يطابقها دافع البطاقة، بدليل من كلام العميل أو استخراج المرحلة 1، لا مجرد اسم المنتج. عند غياب تطابق واضح أخرج candidates فارغة بدل التخمين.`;

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function customerRequest(finalTable: Record<string, unknown>) {
  const ai = object(finalTable['ai_table']);
  const source = object(finalTable['source']);
  return {
    message: source['message'],
    // The conversation history is read once from finalTable.source.context; it is not copied here.
    attachments: source['attachments'],
    information: object(ai['information']),
    topic: object(ai['topic']),
    actions: object(ai['actions']),
  };
}
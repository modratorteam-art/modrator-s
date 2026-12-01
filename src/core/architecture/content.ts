/** Operational content for every architecture node (philosophy, description, AI objective/instructions, I/O).
 * Pure data. Seeds new versions and backfills empty fields; the runtime reads A02/F03/K17 instructions from the DB. */
export interface NodeContent {
  philosophy: string; description: string; ai_objective: string | null; ai_instructions: string | null;
  input_format: Record<string, unknown>; output_format: Record<string, unknown>;
}
type Base = { code: string; name: string; type: string; exec: string };
import { ORDER_EXTRACT } from "@/core/runtime/order";

/** Instructions the runtime executes. Edit them from the UI; the JSON contract of A02 is enforced in code too. */
export const DEFAULT_INSTRUCTIONS: Record<"A02" | "F03" | "G06" | "K17", string> = {
  G06: ORDER_EXTRACT,
  A02: [
    "صنّف رسالة العميل إلى نية واحدة فقط من:",
    "product_inquiry (سؤال عن منتج/سعر/صور/مواصفات/مقاسات/ألوان أو استفسار متابع للمنتج في السياق)",
    "purchase (يريد الشراء أو يرسل بيانات الطلب)",
    "order_status (يسأل عن طلب سابق أو يريد تعديله أو إلغاءه)",
    "complaint (شكوى فعلية عن طلب سابق، منتج مستلم به عيب أو تلف، تأخر شحنة، دفع أو نزاع مالي)",
    "shipping (شحن، توصيل، مدة، استرجاع)",
    "greeting (تحية فقط)",
    "other (غير واضح).",
    "اقرأ رسالة العميل الحالية مع سياق آخر 10 رسائل من العميل وردود النظام قبل التصنيف.",
    "اعتراض العميل على كلام البوت أو استنكاره لمعلومة عن منتج ليس شكوى؛ مثل: «ازاي مش عندك وانت لسه قايلي عليه» أو «بتقول مش عارف المنتج ليه». صنّفه product_inquiry وأكمل حوار المنتج دون إحالة لموظف.",
    "إذا كان العميل يجيب على سؤال سابق من النظام عن منتج أو باقة أو لون أو مقاس، فاستخرج المنتج من ذلك السؤال ولا تعتبر الرد other. مثال: إذا سأل النظام «تحب جملة ولا قطاعي؟» ورد العميل «جملة»، فالنية product_inquiry والمنتج هو المنتج في سؤال النظام.",
    "استخرج اسم المنتج إذا ذُكر صراحة أو كان محور السؤال المباشر في السياق السابق، ولا تخمّن ما لم يُذكر.",
    "إن كانت الرسالة تحمل أكثر من نية اختر الأهم للعميل الآن؛ الشكوى الفعلية عن طلب أو منتج مستلم أولًا، وليس الاعتراض الحواري على رد البوت.",
  ].join("\n"),
  F03: [
    "العميل كتب رسالة غير واضحة. اكتب سؤالًا توضيحيًا واحدًا قصيرًا بالعامية المصرية بلطف.",
    "لا تذكر أي سعر أو منتج أو وعد. اسأل فقط عما يحتاجه لتفيده (أي منتج؟ استفسار أم طلب سابق؟).",
    "اكتب السؤال فقط بدون مقدمات.",
  ].join("\n"),
  K17: [
    "أنت موظف خدمة عملاء لمتجر، تكتب بالعامية المصرية بإيجاز ولطف، في سطرين إلى أربعة أسطر.",
    "القاعدة الصارمة: لا تذكر أي سعر أو رقم أو مدة توصيل أو وعد غير موجود حرفيًا في \"الحقائق\".",
    "إذا وُجد سعر في الحقائق (للمنتج أو لمتغير مثل جملة/قطاعي) فاذكره بوضوح مع اسم المتغير، ولا تعتذر عن عدم معرفة السعر أبدًا طالما يوجد سعر معتمد.",
    "إن لم تتوفر معلومة فقل إنك ستتأكد منها وترد عليه. لا تخترع منتجات أو ألوانًا أو مقاسات.",
    "إن كانت الحقائق فارغة والعميل يسأل عن منتج فاعرض عليه المساعدة في اختيار منتج متاح.",
    "اكتب الرد فقط بدون شرح.",
  ].join("\n"),
};

const STAGE: Record<string, { philosophy: string; input: Record<string, unknown>; output: Record<string, unknown> }> = {
  A: { philosophy: "نفهم ماذا يريد العميل قبل أي شيء؛ نية واحدة واضحة تحدد كل ما بعدها، والشك يذهب للاستيضاح لا للتخمين.",
    input: { message: "text", conversation_context: "last messages" }, output: { intent: "enum", confidence: "0..1", product: "text|null" } },
  B: { philosophy: "كل نية لها مسار مستقل لا يختلط بغيره، حتى لا تتسرب بيانات مسار إلى رد مسار آخر.",
    input: { intent: "enum" }, output: { path: "B01|B02|B03|B04" } },
  C: { philosophy: "الاستفسارات الجديدة والشراء تُجاب من الكتالوج الحقيقي فقط؛ كل معلومة لها حقل ومصدر محدد.",
    input: { message: "text", intent: "enum", product: "text|null" }, output: { line: "C02|C10|C14", required_fields: "field codes" } },
  D: { philosophy: "الطلبات السابقة تُقرأ من قاعدة الطلبات فقط؛ لا نؤكد حالة أو تعديلًا دون سجل فعلي.",
    input: { message: "text", customer: "identity" }, output: { line: "D02|D07|D12", order_ref: "text|null" } },
  E: { philosophy: "الشكوى لا يرد عليها الذكاء الاصطناعي بحلول؛ تُحال فورًا لإنسان مع اعتذار ثابت.",
    input: { message: "text" }, output: { route: "K01", handover: true } },
  F: { philosophy: "عند الغموض نسأل سؤالًا واحدًا قصيرًا بدل أن نخمّن ونخطئ.",
    input: { message: "text", confidence: "number" }, output: { route: "K01", clarification: "text" } },
  G: { philosophy: "الذكاء الاصطناعي لا يقرأ قاعدة البيانات أبدًا؛ الكود يجلب البيانات الحقيقية وتصبح هي الحقيقة الوحيدة المسموح بها. الأسعار والمخزون وحالة الطلب بلا كاش.",
    input: { line: "code", required_fields: "field codes" }, output: { facts: "structured data from sources" } },
  H: { philosophy: "نحوّل البيانات الخام إلى حزمة حقائق مختصرة ومحددة؛ ما ليس في الحزمة لا يُقال للعميل.",
    input: { facts: "structured data" }, output: { fact_pack: { prices: "number[]", phones: "text[]", deliveryPromise: "text|null", items: "array" } } },
  K: { philosophy: "القرار يُبنى على الحزمة فقط؛ مسار بلا إجراء يذهب للصياغة مباشرة، ومسار الإجراء يُنفَّذ مرة واحدة بمفتاح فريد ثم يُصاغ الرد على نتيجته الفعلية.",
    input: { fact_pack: "object", intent: "enum" }, output: { decision: "reply|action", action_result: "object|null", reply_draft: "text" } },
  U: { philosophy: "لا يخرج رد قبل فحص الادعاءات والتأكد أن المحادثة ليست بيد موظف؛ وكل ما حدث يُحفظ ليكون سياق الرسالة القادمة.",
    input: { reply: "text", conversation_status: "open|needs_human|closed" }, output: { delivered: "boolean", saved_context: "object" } },
};

const SPECIFIC: Record<string, Partial<NodeContent>> = {
  A01: { description: "يستقبل الرسالة من الويب هوك بعد تسجيلها في قاعدة البيانات، ويمرر نصها وسياق المحادثة." },
  A02: { description: "يصنف الرسالة إلى نية واحدة من سبع نيات ويستخرج اسم المنتج إن ذُكر صراحة.",
    ai_objective: "تصنيف دقيق للنية بصيغة JSON فقط، دون أي رد للعميل.", ai_instructions: DEFAULT_INSTRUCTIONS.A02 },
  A03: { description: "إذا كانت الثقة أقل من 0.55 يحول إلى مسار الاستيضاح F، والشكوى إلى E، وغير ذلك إلى B01/B02." },
  C15: { description: "يطابق المنتج المذكور مع أسماء الكتالوج النشطة فقط؛ إن لم يوجد لا يُخترع بديل." },
  C20: { description: "يتحقق أن رقم الهاتف مصري صحيح (01x + 8 أرقام) قبل اعتماده." },
  D11: { description: "يمنع التعديل إذا كانت حالة الطلب شُحن أو تم التسليم أو أُلغي." },
  E01: { description: "يستقبل الشكوى ويحولها مباشرة إلى K01 مع علامة الإحالة البشرية." },
  F03: { description: "يكتب سؤالًا توضيحيًا واحدًا دون أي معلومات عن الأسعار أو المنتجات.",
    ai_objective: "سؤال توضيحي واحد قصير يقود العميل لتحديد طلبه.", ai_instructions: DEFAULT_INSTRUCTIONS.F03 },
  G06: { description: "يستخرج من الرسالة ما ذكره العميل صراحة (منتج، لون، مقاس، كمية) دون تخمين.",
    ai_objective: "استخراج الكيانات المذكورة صراحة فقط.", ai_instructions: "استخرج فقط ما ذكره العميل حرفيًا: المنتج، المتغير، الكمية. أعد JSON. أي حقل غير مذكور يكون null." },
  G07: { description: "يجلب المنتجات النشطة ومتغيراتها وأسعارها ومخزونها مباشرة من catalog_items و item_variants (بلا كاش). عقدة حاجزة: فشلها يوقف المسار." },
  G08: { description: "يجلب بيانات العميل وطلباته من customers و orders حسب هوية القناة." },
  K02: { description: "يحدد القرار المطلوب من الحزمة والنية: رد فقط أم تنفيذ إجراء.",
    ai_objective: "اختيار القرار المناسب دون تنفيذ شيء.", ai_instructions: "حدد القرار من القائمة فقط: reply_only, create_order, update_order, cancel_order, handover. لا تختر إجراءً ما لم تكتمل بياناته في الحزمة. أعد JSON." },
  K08: { description: "ينشئ الطلب مرة واحدة فقط بمفتاح فريد (executeOnce) بعد التحقق من المنتج والسعر والمخزون من قاعدة البيانات. عقدة حاجزة." },
  K09: { description: "يعدل الطلب مرة واحدة بمفتاح فريد بعد التأكد من إمكانية التعديل (D11)." },
  K10: { description: "يلغي الطلب مرة واحدة بمفتاح فريد إذا كانت حالته تسمح." },
  K11: { description: "يحول المحادثة إلى needs_human ويقفل الرد الآلي حتى يعيد موظف تفعيله." },
  K17: { description: "يصيغ الرد النهائي من حزمة الحقائق فقط، ثم يمر على فاحص الادعاءات. عقدة حاجزة.",
    ai_objective: "رد قصير ودود بالعامية المصرية لا يحتوي إلا حقائق الحزمة.", ai_instructions: DEFAULT_INSTRUCTIONS.K17 },
  U01: { description: "يستقبل الرد ويشغّل فاحص الادعاءات (الأسعار، الأرقام، الهواتف، وعود التوصيل) ويستبدل غير المسند." },
  U02: { description: "يتحقق ذريًا أن المحادثة ما زالت open قبل الإرسال مباشرة، ثم يرسل إلى Meta. في المحاكي لا يُرسل شيء." },
};

const TYPE_DESC: Record<string, string> = {
  "بداية": "نقطة دخول المرحلة: تستقبل المدخلات وتتحقق من اكتمالها قبل تمريرها.",
  "قرار": "قرار حتمي بقواعد ثابتة يحدد الفرع التالي.",
  "توجيه": "يوجه التدفق إلى الخط أو المسار المناسب حسب النية والبيانات.",
  "استخراج": "يستخرج حقلًا محددًا من مصدره المعتمد دون تخمين.",
  "تنفيذ": "ينفذ خطوة معالجة على البيانات ويمرر نتيجتها.",
  "تحديث": "يحفظ نتيجة في سجل المحادثة أو الطلب.",
  "صياغة": "يصيغ نصًا من البيانات المسموح بها فقط.",
  "إرسال": "يرسل الرد عبر القناة بعد اجتياز كل الفحوص.",
  "نهاية": "يسلم مخرجات المرحلة للمرحلة التالية.",
  AI: "قرار يعتمد على الذكاء الاصطناعي بمخرجات منظمة.",
};

export function nodeContent(n: Base): NodeContent {
  const st = STAGE[n.code[0]!] ?? STAGE["G"]!;
  const sp = SPECIFIC[n.code] ?? {};
  const isAi = n.exec === "AI";
  return {
    philosophy: sp.philosophy ?? st.philosophy,
    description: sp.description ?? `${n.name}: ${TYPE_DESC[n.type] ?? "خطوة في مسار الرد."}`,
    ai_objective: sp.ai_objective ?? (isAi ? `تنفيذ "${n.name}" بدقة بالاعتماد على المدخلات فقط.` : null),
    ai_instructions: sp.ai_instructions ?? (isAi ? `نفّذ "${n.name}" اعتمادًا على المدخلات فقط. لا تخترع أي معلومة غير موجودة. أعد النتيجة بصيغة منظمة.` : null),
    input_format: sp.input_format ?? st.input,
    output_format: sp.output_format ?? st.output,
  };
}

const IO_LABEL: Record<string, string> = {
  message: "نص رسالة العميل", conversation_context: "سياق المحادثة", intent: "النية", confidence: "درجة الثقة", product: "المنتج المذكور",
  path: "المسار", line: "الخط", required_fields: "الحقول المطلوبة", customer: "العميل", order_ref: "مرجع الطلب", route: "الوجهة التالية",
  handover: "تحويل لموظف", clarification: "سؤال الاستيضاح", facts: "البيانات الحقيقية", fact_pack: "حزمة الحقائق", decision: "القرار",
  action_result: "نتيجة الإجراء", reply_draft: "مسودة الرد", reply: "نص الرد", conversation_status: "حالة المحادثة", delivered: "تم الإرسال",
  saved_context: "السياق المحفوظ", prices: "الأسعار", phones: "أرقام الهاتف", deliveryPromise: "وعد التوصيل", items: "المنتجات",
};
const IO_VALUE: Record<string, string> = {
  text: "نص", "text|null": "نص أو فارغ", enum: "قيمة من قائمة", number: "رقم", "0..1": "من 0 إلى 1", boolean: "نعم/لا", object: "كائن",
  "object|null": "كائن أو فارغ", array: "قائمة", "number[]": "قائمة أرقام", "text[]": "قائمة نصوص", code: "كود", identity: "هوية القناة",
  "last messages": "آخر الرسائل", "field codes": "أكواد الحقول", "structured data": "بيانات منظمة", "structured data from sources": "بيانات منظمة من المصادر",
  "reply|action": "رد أو إجراء", "open|needs_human|closed": "مفتوحة / مع موظف / مغلقة", true: "نعم", false: "لا",
};

/** Readable rows for a node's input_format / output_format JSON (unknown keys and values are shown as stored). */
export function ioRows(format: unknown): { label: string; value: string }[] {
  if (!format || typeof format !== "object" || Array.isArray(format)) return [];
  return Object.entries(format as Record<string, unknown>).map(([k, v]) => ({
    label: IO_LABEL[k] ?? k,
    value: v && typeof v === "object" ? ioRows(v).map((r) => r.label).join("، ") : IO_VALUE[String(v)] ?? String(v),
  }));
}

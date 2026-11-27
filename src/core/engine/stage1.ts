// Stage 1 — understanding and analyzing the customer's message (AI). Pure: prompt, input shape and output parsing.
// The prompt below is the owner's text, verbatim. Only the JSON output keys are appended so code can read the fixed format.
export const STAGE1_PROMPT = `تعليمات AI — فهم وتحليل رسالة العميل

أنت مسؤول عن فهم رسالة العميل وتحليلها واستخراج المعلومات اللازمة لتجهيز المعالجة التالية.

1. فهم وتحليل الرسالة

افهم آخر رسالة للعميل في سياق آخر 5 رسائل، مع الاستعانة بآخر تحديث لحالة المحادثة.

استخرج المقصود من كلام العميل وليس الكلمات فقط.

ميّز بين السؤال والطلب والاعتراض والشكوى والتأكيد وغيرها.

حدد سياق المحادثة المرتبط بالرسالة.

2. عناصر التحليل المطلوبة

استخرج وحدد جميع العناصر التالية:

نية العميل.

المعلومة المطلوبة ومعرفاتها من فهرس المعلومات المتاح.

المنتج المقصود.

الطلب المقصود وآخر طلب للعميل.

نوع العميل.

نوع الطلب (جملة، قطاعي، وغيرها).

بيانات العميل (الاسم، الرقم، العنوان، وغيرها).

حالة العميل النفسية.

الاعتراض.

الإجراء المطلوب.

الإجراء القائم حاليًا.

المشكلة أو الشكوى.

سياق المحادثة.

آخر معلومة تم تأكيدها.

المعلومات الناقصة المطلوبة من العميل.

آخر اختيار أو ترشيح تم عرضه على العميل.

3. قواعد التحليل

اعتمد على الرسائل وسياق المحادثة والفهرس المتاح.

لا تخترع معلومات أو تفترض بيانات غير موجودة.

اربط المعلومات المطلوبة بمعرفاتها الصحيحة من الفهرس.

ميّز بين البيانات التاريخية والمعلومات الجديدة.

ميّز بين الإجراء الذي يطلبه العميل والإجراء الجاري بالفعل.

ميّز بين المشكلة والاعتراض والطلب.

لا تستنتج الحالة النفسية دون دليل واضح.

إذا وُجد أكثر من احتمال، وضّح الغموض ولا تختر احتمالًا عشوائيًا.

لا تتخذ قرار التعامل مع العميل ولا تنفذ أي إجراء.

4. قواعد المخرجات

جميع عناصر التحليل إجبارية.

اكتب «غير محدد» أمام أي عنصر لا يمكن تحديده.

قدم النتائج بشكل منظم وواضح وبصيغة ثابتة.

لا تضف معلومات خارج العناصر المطلوبة.`;

/** The 16 mandatory elements, in the owner's order. key = fixed JSON key, label = the owner's wording. */
export const STAGE1_ELEMENTS = [
  ["intent", "نية العميل"],
  ["requested_info", "المعلومة المطلوبة ومعرفاتها من فهرس المعلومات المتاح"],
  ["product", "المنتج المقصود"],
  ["order", "الطلب المقصود وآخر طلب للعميل"],
  ["customer_type", "نوع العميل"],
  ["order_type", "نوع الطلب (جملة، قطاعي، وغيرها)"],
  ["customer_data", "بيانات العميل (الاسم، الرقم، العنوان، وغيرها)"],
  ["mood", "حالة العميل النفسية"],
  ["objection", "الاعتراض"],
  ["requested_action", "الإجراء المطلوب"],
  ["current_action", "الإجراء القائم حاليًا"],
  ["problem", "المشكلة أو الشكوى"],
  ["context", "سياق المحادثة"],
  ["last_confirmed", "آخر معلومة تم تأكيدها"],
  ["missing_info", "المعلومات الناقصة المطلوبة من العميل"],
  ["last_offered", "آخر اختيار أو ترشيح تم عرضه على العميل"],
] as const;
export type Stage1Key = (typeof STAGE1_ELEMENTS)[number][0];
export const UNSET = "غير محدد";

export interface Stage1Result {
  elements: Record<Stage1Key, string>;
  /** Index ids the AI linked to the requested info, kept only when they exist in the index. */
  requestedIds: string[];
}

/** Output format line (technical only: names the fixed JSON keys for the owner's elements). */
export function stage1Instructions(custom?: string | null): string {
  const keys = STAGE1_ELEMENTS.map(([k, l]) => `"${k}": "${l}"`).join(", ");
  return `${custom?.trim() || STAGE1_PROMPT}\n\nOUTPUT FORMAT: return only one JSON object with exactly these keys (string values, «${UNSET}» when undetermined): {${keys}, "requested_info_ids": ["ids from the index"]}`;
}

export interface IndexEntry { name: string; id: string; branch1: string; branch2: string }

export function stage1Input(a: { lastMessage: string; recent: { direction: string; body: string }[]; lastState: unknown; index: IndexEntry[] }) {
  return JSON.stringify({
    آخر_رسالة_من_العميل: a.lastMessage,
    آخر_5_رسائل: a.recent.slice(-5).map((m) => ({ من: m.direction === "inbound" ? "العميل" : "المتجر", النص: m.body.slice(0, 600) })),
    آخر_تحديث_لحالة_المحادثة: a.lastState ?? UNSET,
    فهرس_المعلومات: a.index.map((e) => ({
      المسار_الدلالي: `${e.branch1} > ${e.branch2} > ${e.name}`,
      اسم_المعلومة: e.name,
      المعرف_الأساسي: e.id,
      التفريع_الأول: e.branch1,
      التفريع_الثاني: e.branch2,
    })),
  });
}

const text = (v: unknown): string => {
  if (typeof v === "string") return v.trim() || UNSET;
  if (v == null) return UNSET;
  if (Array.isArray(v)) return v.length ? v.map(text).join("، ") : UNSET;
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

/** Every element is mandatory: missing ones become «غير محدد»; ids are kept only if they exist in the index. */
export function parseStage1(raw: Record<string, unknown>, index: IndexEntry[]): Stage1Result {
  const elements = Object.fromEntries(STAGE1_ELEMENTS.map(([k]) => [k, text(raw[k])])) as Record<Stage1Key, string>;
  const known = new Set(index.map((e) => e.id));
  const ids = Array.isArray(raw["requested_info_ids"]) ? raw["requested_info_ids"] : [];
  const requestedIds = [...new Set(ids.filter((x): x is string => typeof x === "string" && known.has(x)))];
  return { elements, requestedIds };
}

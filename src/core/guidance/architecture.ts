import { guidanceCardInputSchema } from "./types";

export type ArchitectureField = {
  name: string;
  type: string;
  required: boolean;
  description: string;
};

export type GuidanceArchitectureStep = {
  id: string;
  number: string;
  name: string;
  philosophy: string;
  inputs: ArchitectureField[];
  outputs: string[];
  aiInstructions?: string;
  codePaths: string[];
  databasePaths?: string[];
};

export const GUIDANCE_AI_INSTRUCTIONS =
  'أنت محلل تعليمات لنظام رد آلي تجاري. حلل النص العربي إلى بطاقات ذرية مستقلة؛ لا تدمج معلومتين أو قاعدتين مختلفتين في بطاقة واحدة. أعد JSON صالحًا فقط بالشكل {"cards":[...]}. أخرج دائمًا الحقول المطلوبة لكل بطاقة: title, card_type, scope, activation, content, target_capability؛ وactivation يحوي intents وkeywords وproduct_id وscopes. مثال شكل البطاقة: {"title":"قاعدة الشحن","card_type":"conditional_fact","scope":"shipping","activation":{"intents":["shipping"],"keywords":[],"product_id":null,"scopes":["shipping"]},"content":"النص الحرفي","target_capability":"G15.store_context"}. الأنواع: conditional_fact أو behavior_rule أو routing_override. النطاقات: global, product, shipping, purchase, order_manage, objection, clarification. القدرات فقط: G15.store_context أو C15.default_product أو C15.product_matching أو K17.response_behavior أو K11.safe_handover. للمنتج الافتراضي استخدم C15.default_product واربط product_id بمعرف مطابق تمامًا لقائمة catalog_items المرفقة؛ لا تخترع معرفًا ولا تستخدم scope=product إن لم يوجد المنتج الحقيقي. لقواعد المطابقة استخدم C15.product_matching. لا تستخدم keywords وحدها: أضف intent أو scope أو product_id عندما يكون ذلك ممكنًا. الأولوية 50. content نص البطاقة نفسه دون شرح.';

export const GUIDANCE_AI_CONTEXT =
  "كل بطاقة يجب أن تكون قابلة للتعديل مستقلة. لا تُخرج مرحلة غير موجودة. لا تسمح لأي بطاقة بتجاوز بوابة الإرسال أو منع Claims Verification أو تنفيذ إنشاء طلب مباشرة.";

export const GUIDANCE_CARD_INPUT_FIELDS: readonly ArchitectureField[] = [
  { name: "title", type: "string (2..160)", required: true, description: "عنوان البطاقة" },
  {
    name: "card_type",
    type: "conditional_fact | behavior_rule | routing_override",
    required: true,
    description: "نوع البطاقة التنفيذي",
  },
  {
    name: "scope",
    type: "global | product | shipping | purchase | order_manage | objection | clarification",
    required: true,
    description: "نطاق تفعيل البطاقة",
  },
  {
    name: "activation",
    type: "object",
    required: true,
    description: "intents[] وkeywords[] وproduct_id وscopes[]",
  },
  { name: "content", type: "string (1..10000)", required: true, description: "نص البطاقة" },
  { name: "active", type: "boolean", required: false, description: "حالة التفعيل؛ الافتراضي true" },
  {
    name: "priority",
    type: "integer (0..1000)",
    required: false,
    description: "أولوية المطابقة؛ الافتراضي 50",
  },
  {
    name: "product_id",
    type: "uuid | null",
    required: false,
    description: "معرف منتج من نفس مساحة العمل",
  },
  { name: "section", type: "string | null (max 120)", required: false, description: "قسم اختياري" },
  {
    name: "source_reference",
    type: "string | null (max 500)",
    required: false,
    description: "مرجع مصدر اختياري",
  },
  {
    name: "target_capability",
    type: "string (1..120)",
    required: true,
    description: "معرف قدرة من Capability Registry",
  },
] as const;

export const GUIDANCE_ARCHITECTURE_STEPS: readonly GuidanceArchitectureStep[] = [
  {
    id: "receive",
    number: "01",
    name: "الاستقبال وإنشاء سجل المصدر",
    philosophy:
      "لا نحلل نصًا مجهول المصدر: نحفظ النص الأصلي أولًا ونربطه بمساحة العمل والمستخدم حتى تبقى كل بطاقة قابلة للتتبع.",
    inputs: [
      {
        name: "workspaceId",
        type: "uuid",
        required: true,
        description: "مساحة العمل القادمة من useScope().workspaceId",
      },
      {
        name: "sourceText",
        type: "string (1..20000 بعد trim)",
        required: true,
        description: "النص العربي الذي أدخله المدير",
      },
      {
        name: "context.userId",
        type: "uuid",
        required: true,
        description: "المستخدم المصادق عليه عبر requireSupabaseAuth",
      },
      {
        name: "context.supabase",
        type: "Supabase client",
        required: true,
        description: "عميل قاعدة البيانات المرتبط بجلسة المستخدم",
      },
    ],
    outputs: [
      "حفظ النص الأصلي في سجل خاص بالمساحة مع تسجيل صاحبه وحالة التحليل الحالية.",
      "إنشاء رقم متابعة للعملية لربط النص الأصلي بالبطاقات الناتجة ومنع تكرار الإنشاء.",
    ],
    codePaths: [
      "src/lib/guidance.functions.ts:createGuidanceCards",
      "requireSupabaseAuth",
      "canManage",
    ],
    databasePaths: [
      "سجل النصوص الأصلية في قاعدة البيانات",
      "ربط النص بمساحة العمل وصاحب العملية",
      "حالة التحليل: جارٍ، مكتمل، أو فشل",
    ],
  },
  {
    id: "ai-analysis",
    number: "02",
    name: "التحليل الطبيعي عبر AI",
    philosophy:
      "الذكاء الاصطناعي يحلل النص، لكنه لا يعرّف قدرات جديدة ولا يملك صلاحية تجاوز المسارات المنفذة.",
    inputs: [
      {
        name: "scope.workspace_id",
        type: "uuid",
        required: true,
        description: "مساحة العمل للفوترة والعزل",
      },
      {
        name: "scope.system",
        type: "any",
        required: true,
        description: "السياق النظامي؛ يمرر حاليًا بقيمة null",
      },
      { name: "sourceText", type: "string", required: true, description: "النص الأصلي للتحليل" },
      {
        name: "key",
        type: "string",
        required: true,
        description: "guidance:{promptId} لمنع التكرار",
      },
      {
        name: "provider",
        type: "resolveAi() result",
        required: true,
        description: "المزود والنموذج الحاليان",
      },
    ],
    outputs: [
      "نتيجة منظمة تحتوي على البطاقات التي فهمها الذكاء الاصطناعي من النص.",
      "تسجيل معلومات الاستخدام والتكلفة لأغراض الفوترة والمتابعة.",
    ],
    aiInstructions: `${GUIDANCE_AI_INSTRUCTIONS}\n\n${GUIDANCE_AI_CONTEXT}`,
    codePaths: [
      "src/lib/guidance.server.ts:extractGuidanceCards",
      "resolveAi",
      "streamText",
      "billedAiCall",
    ],
  },
  {
    id: "atomic-decomposition",
    number: "03",
    name: "التفكيك إلى بطاقات ذرية",
    philosophy:
      "كل معلومة أو قاعدة مستقلة تصبح سجلًا مستقلًا قابلًا للتعديل والتفعيل والتعطيل والحذف دون التأثير على البطاقات الأخرى.",
    inputs: [
      {
        name: "result.text",
        type: "string",
        required: true,
        description: "JSON النصي العائد من AI",
      },
      {
        name: "cards",
        type: "array (1..20)",
        required: true,
        description: "المصفوفة الموجودة داخل JSON باسم cards",
      },
      ...GUIDANCE_CARD_INPUT_FIELDS,
    ],
    outputs: [
      "تحويل كل قاعدة أو معلومة مستقلة إلى بطاقة منفصلة.",
      "استخدام بطاقة آمنة مبنية على النص الأصلي إذا تعذر فهم نتيجة الذكاء الاصطناعي.",
      "منع ظهور رسائل تقنية للمستخدم عند وجود نتيجة ناقصة أو غير صالحة.",
    ],
    codePaths: [
      "src/lib/guidance.server.ts:parseExtractedCards",
      "fallbackGuidanceCard",
      "guidanceExtractionSchema",
    ],
  },
  {
    id: "classification",
    number: "04",
    name: "التصنيف وربط القدرة التنفيذية",
    philosophy:
      "النوع والنطاق ليسا وصفًا بصريًا فقط؛ كل بطاقة يجب أن ترتبط بمسار موجود فعلًا في Capability Registry.",
    inputs: [
      {
        name: "card_type",
        type: "GuidanceCardType",
        required: true,
        description: "conditional_fact أو behavior_rule أو routing_override",
      },
      {
        name: "scope",
        type: "GuidanceScope",
        required: true,
        description:
          "global أو product أو shipping أو purchase أو order_manage أو objection أو clarification",
      },
      {
        name: "target_capability",
        type: "string",
        required: true,
        description: "المعرف المطلوب التحقق منه",
      },
      {
        name: "GUIDANCE_CAPABILITIES",
        type: "readonly GuidanceCapability[]",
        required: true,
        description: "السجل الوحيد للقدرات المدعومة",
      },
    ],
    outputs: [
      "ربط البطاقة بمسار تنفيذي موجود ومسموح به داخل النظام.",
      "اختيار المسار المناسب تلقائيًا عندما لا يتوافق النوع مع الاختيار المقترح.",
      "إحالات العملاء لا تذهب إلا إلى مسار الإحالة الآمنة.",
    ],
    codePaths: [
      "src/core/guidance/capabilities.ts",
      "src/lib/guidance.server.ts:validateCard",
      "isCapabilitySupported",
      "capabilityFor",
    ],
  },
  {
    id: "validation",
    number: "05",
    name: "التحقق الأمني والمخطط",
    philosophy:
      "التحقق يتم قبل الحفظ وعلى طبقتين: Zod في الكود ثم قيود PostgreSQL وRLS؛ البطاقة لا تصبح حقيقة لمجرد أن AI اقترحها.",
    inputs: [
      {
        name: "guidanceCardInputSchema",
        type: "Zod object",
        required: true,
        description: "المخطط الفعلي للحقول والقيم والمدى",
      },
      { name: "workspace_id", type: "uuid", required: true, description: "مساحة العمل الحالية" },
      {
        name: "product_id",
        type: "uuid | null",
        required: false,
        description: "يتم التحقق من وجوده داخل catalog_items لنفس workspace_id",
      },
      {
        name: "auth.uid()",
        type: "uuid",
        required: true,
        description: "هوية المستخدم التي تطبق عليها RLS",
      },
    ],
    outputs: [
      "بطاقة مستوفية للبيانات المطلوبة وقابلة للحفظ.",
      "رفض بطاقة مرتبطة بمنتج من دون اختيار منتج فعلي.",
      "رفض أي منتج لا ينتمي إلى مساحة العمل الحالية.",
      "حماية القراءة والتعديل والحذف بحسب عضوية المستخدم وصلاحيته.",
    ],
    codePaths: [
      "src/core/guidance/types.ts",
      "src/lib/guidance.functions.ts:canManage",
      "normalizeGuidanceCards",
    ],
    databasePaths: [
      "guidance_cards_product_scope_check",
      "guidance_cards_target_check",
      "guidance_cards_* RLS policies",
    ],
  },
  {
    id: "persistence",
    number: "06",
    name: "الحفظ والتتبع",
    philosophy:
      "الحفظ يحافظ على علاقة المصدر بالبطاقات، ويجعل كل بطاقة سجلًا مستقلًا له lifecycle واضح.",
    inputs: [
      { name: "workspace_id", type: "uuid", required: true, description: "من data.workspaceId" },
      { name: "prompt_id", type: "uuid", required: true, description: "من guidance_prompts.id" },
      { name: "created_by", type: "uuid", required: true, description: "من context.userId" },
      {
        name: "normalized cards",
        type: "GuidanceCardInput[]",
        required: true,
        description: "بعد التحقق والتطبيع",
      },
    ],
    outputs: [
      "حفظ كل بطاقة كسجل مستقل وإعادتها للواجهة لمراجعتها.",
      "تسجيل نجاح العملية بعد حفظ جميع البطاقات.",
      "تسجيل سبب الفشل وإبقاء النص الأصلي قابلًا للتتبع عند حدوث مشكلة.",
    ],
    codePaths: ["src/lib/guidance.functions.ts:createGuidanceCards", "normalizeGuidanceCards"],
    databasePaths: [
      "سجل مستقل لكل بطاقة توجيه",
      "حالة عملية الإنشاء وسبب الفشل عند الحاجة",
      "تحديث وقت تعديل البطاقة تلقائيًا",
    ],
  },
  {
    id: "runtime",
    number: "07",
    name: "التطبيق داخل محرك الرد الحالي",
    philosophy:
      "بطاقات التوجيه تضيف سياقًا منضبطًا إلى runArchitecture ولا تنشئ محرك رد موازٍ ولا تتجاوز بوابات الأمان النهائية.",
    inputs: [
      {
        name: "workspace_id",
        type: "uuid",
        required: true,
        description: "المساحة الحالية في runtime",
      },
      { name: "intent", type: "string", required: true, description: "نية الرسالة بعد التحليل" },
      {
        name: "message",
        type: "string",
        required: true,
        description: "رسالة العميل والسياق الدلالي",
      },
      {
        name: "product_id",
        type: "uuid | null",
        required: false,
        description: "المنتج الحقيقي بعد تحديده",
      },
      {
        name: "active guidance_cards",
        type: "GuidanceCard[]",
        required: true,
        description: "البطاقات النشطة من نفس مساحة العمل",
      },
    ],
    outputs: [
      "اختيار البطاقات المناسبة بناءً على نية العميل وسياق الرسالة والمنتج والموقف.",
      "إضافة التوجيهات المعتمدة إلى سياق الرد الحالي.",
      "تطبيق الإحالة الآمنة فقط عندما تنطبق شروطها.",
      "استمرار بوابات الإرسال ومنع التكرار والتحقق من صحة الادعاءات كحماية نهائية.",
    ],
    codePaths: [
      "src/lib/runtime.server.ts",
      "selectGuidanceCards",
      "matchesGuidanceCard",
      "runArchitecture",
    ],
  },
];

const schemaFieldNames = Object.keys(guidanceCardInputSchema.shape).sort();
const architectureFieldNames = GUIDANCE_CARD_INPUT_FIELDS.map((field) => field.name).sort();
if (schemaFieldNames.join(",") !== architectureFieldNames.join(",")) {
  throw new Error("Guidance architecture fields are out of sync with guidanceCardInputSchema");
}

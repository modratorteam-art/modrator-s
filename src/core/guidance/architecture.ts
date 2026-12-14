import { guidanceCardInputSchema } from "./types";
import { INTENTS } from "@/core/runtime/intent";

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
  businessInputs: { label: string; description: string }[];
  businessOutputs: string[];
  inputs: ArchitectureField[];
  outputs: string[];
  aiInstructions?: string;
  codePaths: string[];
  databasePaths?: string[];
};

export const GUIDANCE_AI_INSTRUCTIONS = `أنت محلل تعليمات لنظام رد آلي تجاري. حلل النص العربي إلى بطاقات ذرية مستقلة؛ لا تدمج معلومتين أو قاعدتين مختلفتين في بطاقة واحدة. أعد JSON صالحًا فقط بالشكل {"cards":[...]}. أخرج دائمًا الحقول المطلوبة لكل بطاقة: title, card_type, scope, activation, content, target_capability؛ وactivation يحوي intents وkeywords وproduct_id وscopes. مثال شكل البطاقة: {"title":"قاعدة الشحن","card_type":"conditional_fact","scope":"shipping","activation":{"intents":["shipping"],"keywords":[],"product_id":null,"scopes":["shipping"]},"content":"النص الحرفي","target_capability":"G15.store_context"}. الأنواع: conditional_fact أو behavior_rule أو routing_override. النطاقات: global, product, shipping, purchase, order_manage, objection, clarification. القدرات فقط: G15.store_context أو C15.default_product أو C15.product_matching أو K17.response_behavior أو K11.safe_handover. للمنتج الافتراضي استخدم C15.default_product واربط product_id بمعرف مطابق تمامًا لقائمة catalog_items المرفقة؛ لا تخترع معرفًا ولا تستخدم scope=product إن لم يوجد المنتج الحقيقي. لقواعد المطابقة استخدم C15.product_matching. لا تستخدم keywords وحدها: أضف intent أو scope أو product_id عندما يكون ذلك ممكنًا. الأولوية 50. content نص البطاقة نفسه دون شرح.\nالنيات المسموح بها حصرًا داخل activation.intents هي فقط: [${INTENTS.join(", ")}]. لا تبتكر أو تُخرج أي نية خارج هذه القائمة المعتمدة نهائيًا.`;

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
    name: "استلام تعليمات المتجر",
    philosophy:
      "نحفظ ما يكتبه المدير أولًا حتى تبقى كل بطاقة مرتبطة بمصدرها ويمكن الرجوع إليها لاحقًا.",
    businessInputs: [
      { label: "تعليمات المتجر", description: "النص الذي يضيفه المدير لتحويله إلى توجيهات عملية." },
      { label: "مساحة العمل", description: "المتجر الذي ستُحفظ فيه التعليمات وبطاقاتها." },
      {
        label: "صلاحية الإدارة",
        description: "تأكيد أن من يضيف التعليمات مخوّل بإدارة إعدادات المتجر.",
      },
    ],
    businessOutputs: [
      "حفظ نص التعليمات للرجوع إليه ومراجعة مصدر البطاقات.",
      "إنشاء سجل متابعة يوضح حالة التحليل والحفظ.",
    ],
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
    name: "فهم تعليمات المتجر",
    philosophy:
      "يستخرج النظام معنى التعليمات ويقترح توجيهات مناسبة، بينما تبقى صلاحيات المتجر وقواعده ثابتة.",
    businessInputs: [
      { label: "نص المدير", description: "التوجيهات والمعلومات التي كتبها صاحب المتجر." },
      {
        label: "المنتجات المسجلة",
        description: "أسماء المنتجات ومعرّفاتها لمساعدة النظام على ربط التوجيه بالمنتج الصحيح.",
      },
    ],
    businessOutputs: [
      "اقتراح بطاقات مستقلة للحقائق المشروطة وقواعد الرد والإحالة.",
      "تسجيل استخدام التحليل لمتابعة التكلفة والنتيجة.",
    ],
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
    name: "تقسيم التعليمات إلى بطاقات مستقلة",
    philosophy:
      "تُفصل كل معلومة أو قاعدة في بطاقة مستقلة حتى يمكن تعديلها أو إيقافها دون التأثير على غيرها.",
    businessInputs: [
      { label: "التعليمات المحللة", description: "المعنى الذي استخلصه النظام من نص المدير." },
      { label: "كل قاعدة أو معلومة", description: "تُفحص كل بطاقة على حدة قبل قبولها." },
    ],
    businessOutputs: [
      "بطاقة مستقلة لكل معلومة أو قاعدة حتى يسهل تعديلها أو إيقافها.",
      "الاحتفاظ بتوجيه آمن عند تعذر فهم النص، دون عرض أخطاء تقنية للمدير.",
    ],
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
    name: "تحديد نوع التوجيه ومكان تطبيقه",
    philosophy:
      "يحدد النظام نوع التوجيه والموقف الذي ينطبق فيه، ثم يربطه بمهمة معتمدة داخل المتجر.",
    businessInputs: [
      {
        label: "نوع التوجيه",
        description: "هل هي معلومة، قاعدة لطريقة الرد، أم إحالة إلى فريق العمل؟",
      },
      { label: "الموقف المقصود", description: "مثل منتج أو شحن أو شراء أو متابعة طلب أو استيضاح." },
      {
        label: "طريقة التطبيق",
        description: "يربط النظام البطاقة بمهمة موجودة وآمنة داخل المتجر.",
      },
    ],
    businessOutputs: [
      "تحديد مكان تطبيق التوجيه داخل رحلة المحادثة.",
      "منع إنشاء مسارات جديدة أو إحالات غير معتمدة من النص وحده.",
    ],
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
    name: "فحص صحة التوجيه وحماية البيانات",
    philosophy:
      "تُراجع بيانات البطاقة والمنتج والصلاحيات قبل الحفظ؛ اقتراح النظام وحده لا يجعله حقيقة معتمدة.",
    businessInputs: [
      { label: "بيانات البطاقة", description: "عنوان واضح ونوع ونطاق ونص التوجيه وشروط تطبيقه." },
      {
        label: "المنتج المرتبط",
        description: "إذا تعلقت البطاقة بمنتج، يجب أن يكون موجودًا ونشطًا في المتجر نفسه.",
      },
      { label: "صلاحيات المستخدم", description: "تُحفظ البطاقات وتُدار ضمن صلاحيات مساحة العمل." },
    ],
    businessOutputs: [
      "قبول البطاقات المكتملة والمرتبطة ببيانات صحيحة فقط.",
      "رفض أي منتج أو توجيه غير مسموح به في مساحة العمل.",
    ],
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
    name: "حفظ البطاقات ومتابعة نتيجتها",
    philosophy: "تُحفظ البطاقات مع مصدرها لتسهيل مراجعتها وإدارة كل واحدة منها بشكل مستقل.",
    businessInputs: [
      { label: "البطاقات المتحققة", description: "التوجيهات التي اجتازت فحوص الصحة والصلاحيات." },
      { label: "صاحب التغيير", description: "حساب المدير الذي أنشأ البطاقات أو عدّلها." },
    ],
    businessOutputs: [
      "حفظ كل بطاقة مع إمكانية مراجعتها وتعديلها بصورة مستقلة.",
      "تسجيل اكتمال العملية أو سبب تعذر الحفظ لمراجعته لاحقًا.",
    ],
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
    name: "تطبيق التوجيه أثناء خدمة العميل",
    philosophy:
      "تُطبّق البطاقة المناسبة أثناء المحادثة ضمن مسار الرد المعتاد، دون تجاوز حماية الإرسال أو التأكد من الأسعار.",
    businessInputs: [
      { label: "رسالة العميل", description: "ما كتبه العميل وما يوضّح موضوع المحادثة." },
      { label: "سياق المحادثة", description: "النية والمنتج والطلب السابق عند توفره." },
      {
        label: "التوجيهات الفعالة",
        description: "البطاقات التي تنطبق على هذا العميل والموقف الحالي.",
      },
    ],
    businessOutputs: [
      "إضافة التوجيه المناسب إلى صياغة الرد أو إحالة الحالة لموظف عند الحاجة.",
      "التحقق من الأسعار والوعود والحفاظ على بوابات الإرسال ومنع التكرار.",
    ],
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

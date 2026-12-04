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
  'أنت محلل تعليمات لنظام رد آلي تجاري. حلل النص العربي إلى بطاقات ذرية مستقلة؛ لا تدمج معلومتين أو قاعدتين مختلفتين في بطاقة واحدة. أعد JSON فقط بالشكل {"cards":[...]}. الأنواع المسموحة: conditional_fact لمعلومة مشروطة، behavior_rule لقاعدة أسلوب/سلوك، routing_override لتوجيه آمن نحو إحالة أو مسار مدعوم. النطاقات: global, product, shipping, objection. استخدم target_capability من القائمة فقط: G15.store_context أو K17.response_behavior أو K11.safe_handover. لا تستخدم keywords وحدها: أضف intent أو scope أو product_id عندما يكون ذلك ممكنًا، واترك product_id فارغًا إن لم يوجد معرف حقيقي. الأولوية الافتراضية 50. لا تخترع معرفات منتجات أو أرقامًا. content يجب أن يكون نص البطاقة نفسه دون شرح.';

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
    type: "global | product | shipping | objection",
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
      "إدخال guidance_prompts: workspace_id, source_text, status=processing, created_by",
      "prompt.data.id يستخدم كـ promptId وكمفتاح idempotency: guidance:{promptId}",
    ],
    codePaths: [
      "src/lib/guidance.functions.ts:createGuidanceCards",
      "requireSupabaseAuth",
      "canManage",
    ],
    databasePaths: [
      "guidance_prompts.id",
      "guidance_prompts.workspace_id",
      "guidance_prompts.source_text",
      "guidance_prompts.status",
      "guidance_prompts.created_by",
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
      "نص JSON من response.text",
      "usage: model, inputTokens, outputTokens",
      "الفوترة عبر billedAiCall بالعملية guidance_cards_extraction",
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
      "مصفوفة بطاقات مستقلة من guidanceExtractionSchema",
      "البطاقة الاحتياطية عند JSON غير صالح: behavior_rule + global + K17.response_behavior + content=sourceText",
      "المخرجات غير الصالحة لا تُسرّب كخطأ Zod للمستخدم",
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
        description: "global أو product أو shipping أو objection",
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
      "بطاقة مرتبطة بقدرة مدعومة: G15.store_context أو K17.response_behavior أو K11.safe_handover",
      "تصحيح تلقائي إلى capabilityFor عند عدم توافق النوع والنطاق",
      "routing_override مقيد بـ K11.safe_handover فقط",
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
      "بطاقة قابلة للإدراج وتلتزم بأنواع الحقول وحدودها",
      "رفض بطاقة product بلا product_id",
      "رفض المنتج الذي لا ينتمي إلى workspace_id الحالية",
      "عزل القراءة والكتابة عبر is_workspace_member وhas_workspace_role",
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
      "إدخال guidance_cards لكل بطاقة مستقلة ثم select(*) لإرجاع السجلات",
      "تحديث guidance_prompts.status إلى completed عند النجاح",
      "تحديث guidance_prompts.status إلى failed وerror_message عند الفشل",
    ],
    codePaths: ["src/lib/guidance.functions.ts:createGuidanceCards", "normalizeGuidanceCards"],
    databasePaths: [
      "guidance_cards",
      "guidance_prompts.status",
      "guidance_prompts.error_message",
      "guidance_cards.updated trigger",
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
      "بطاقات مطابقة مرتبة حسب priority بعد intent والسياق والمنتج والنطاق",
      "تمرير السياق إلى F03 وK17 داخل runArchitecture",
      "routing_override آمن فقط إلى K11.safe_handover",
      "بقاء autoReplyGate وidempotency وverifyClaims كضوابط نهائية",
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

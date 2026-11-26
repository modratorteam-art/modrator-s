// Read-only description of the 7-stage customer reply engine (src/core/engine) + the owner's System Prompts for AI stages 1, 4, 6.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { STAGE1_PROMPT } from "@/core/engine/stage1";
import { STAGE4_PROMPT } from "@/core/engine/stage4";
import { STAGE6_PROMPT } from "@/core/engine/stage6";
import { scopeKey, type Scope } from "./scope";

export interface ReplyStage {
  n: number; title: string; ai: boolean;
  philosophy: string; inputs: string[]; outputs: string[]; format: string;
  defaultPrompt?: string;
}

export const REPLY_STAGES: ReplyStage[] = [
  { n: 1, title: "فهم وتحليل رسالة العميل", ai: true, defaultPrompt: STAGE1_PROMPT,
    philosophy: "نفهم العميل قبل أي شيء: ماذا يريد، ومن هو، وما حالته، وما المعلومات التي نحتاجها للرد عليه.",
    inputs: ["آخر رسالة من العميل", "آخر رسائل المحادثة", "آخر حالة محفوظة للمحادثة", "فهرس المعلومات من صفحة دمج المعلومات"],
    outputs: ["نية العميل واحتياجه", "المنتج أو الخدمة محل الحديث", "نوع العميل وحالته", "أرقام المعلومات المطلوبة من الفهرس"],
    format: `{\n  "intent": "الاستفسار عن سعر الشحن",\n  "item": "شنطة كروس جلد",\n  "customer_type": "عميل جديد",\n  "mood": "مهتم",\n  "requested_info_ids": ["SH-01", "PR-03"]\n}` },
  { n: 2, title: "استرجاع المعلومات المطلوبة", ai: false,
    philosophy: "نجلب فقط المعلومات التي طلبها الفهم، من صفحة دمج المعلومات النشطة، بلا زيادة ولا تخمين.",
    inputs: ["أرقام المعلومات المطلوبة من المرحلة 1", "المعلومات النشطة في صفحة دمج المعلومات"],
    outputs: ["قائمة المعلومات المطابقة بقيمها وشروط استخدامها"],
    format: `[\n  { "info_id": "SH-01", "info_name": "سعر الشحن", "info_value": "50 جنيه", "use_when": "سؤال عن الشحن" }\n]` },
  { n: 3, title: "دمج الملف الموحد", ai: false,
    philosophy: "نجمع الفهم والمعلومات المسترجعة في ملف واحد مرتب يكون المرجع الوحيد للقرار.",
    inputs: ["نتيجة المرحلة 1", "المعلومات المسترجعة من المرحلة 2", "المنتجات النشطة"],
    outputs: ["الملف الموحد للرسالة"],
    format: `{\n  "understanding": { "...": "..." },\n  "info": [ { "info_id": "SH-01", "info_value": "50 جنيه" } ],\n  "item_id": "uuid أو null"\n}` },
  { n: 4, title: "اتخاذ القرار", ai: true, defaultPrompt: STAGE4_PROMPT,
    philosophy: "نقرر ماذا نفعل مع العميل من قائمة قرارات مسموحة فقط، ونحدد ترتيبها وما ينقصها.",
    inputs: ["الملف الموحد", "آخر حالة للمحادثة"],
    outputs: ["ملخص موقف العميل", "القرارات وترتيبها", "البيانات الناقصة", "متطلبات التنفيذ والتحذيرات"],
    format: `{\n  "situation_summary": "العميل يسأل عن الشحن",\n  "decisions": ["الرد بمعلومة"],\n  "required_info": [],\n  "execution_requirements": { "requires_action": false },\n  "reasons": "المعلومة متاحة"\n}` },
  { n: 5, title: "تنفيذ القرار", ai: false,
    philosophy: "ننفذ القرارات بالترتيب ونسجل نتيجة كل خطوة كما حدثت فعلًا، ونتوقف عند أول فشل.",
    inputs: ["قرارات المرحلة 4", "الملف الموحد"],
    outputs: ["نتيجة تنفيذ كل قرار", "البيانات المتاحة للرد"],
    format: `{\n  "results": [ { "decision": "الرد بمعلومة", "status": "تم بنجاح" } ],\n  "facts": ["تكلفة الشحن 50 جنيه"]\n}` },
  { n: 6, title: "صياغة الرد النهائي", ai: true, defaultPrompt: STAGE6_PROMPT,
    philosophy: "نكتب ردًا بشريًا واضحًا بنبرة المتجر، مبنيًا فقط على ما تقرر وما نُفّذ.",
    inputs: ["آخر رسالة وسياق المحادثة", "نتائج المرحلة 5", "نبرة وأسلوب الرد من الإعدادات"],
    outputs: ["نص الرد الذي يصل للعميل"],
    format: `"أهلًا يا فندم! مصاريف الشحن 50 جنيه لكل المحافظات."` },
  { n: 7, title: "تحديث حالة المحادثة", ai: false,
    philosophy: "نحفظ ما عرفناه عن العميل حتى تبدأ الرسالة القادمة من حيث انتهينا.",
    inputs: ["نتيجة المرحلة 1", "نتائج المرحلة 5", "الرد النهائي", "الحالة السابقة"],
    outputs: ["حالة المحادثة بحقولها السبعة عشر"],
    format: `{\n  "آخر نية للعميل": "الاستفسار عن الشحن",\n  "آخر رد تم الرد به على العميل": "أهلًا يا فندم! ...",\n  "حالة المحادثة الحالية": "بانتظار رد العميل"\n}` },
];

export const replyPromptsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["reply-prompts", ...scopeKey(s)],
    queryFn: async () => {
      const r = await supabase.from("reply_engine_prompts").select("stage, prompt, updated_at").eq("workspace_id", s.workspaceId).eq("system", s.system);
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
  });

export function useSaveReplyPrompt(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { stage: number; prompt: string }) => {
      const r = await supabase.from("reply_engine_prompts")
        .upsert({ workspace_id: s.workspaceId, system: s.system, stage: v.stage, prompt: v.prompt }, { onConflict: "workspace_id,system,stage" }).select("stage");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحفظ");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["reply-prompts", ...scopeKey(s)] }),
  });
}

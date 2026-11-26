// Owner-pasted System Prompts for the AI stages of guidance-card processing. Stored verbatim.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scopeKey, type Scope } from "./scope";

export const CARD_PROMPT_STAGES = [
  { stage: 2, label: "المرحلة الثانية: فهم وتحليل المحتوى" },
  { stage: 3, label: "المرحلة الثالثة: تفكيك وتصنيف المحتوى" },
  { stage: 5, label: "المرحلة الخامسة: المطابقة وتحديد نوع المعلومة واتخاذ القرار" },
  { stage: 7, label: "المرحلة السابعة: تلخيص وعرض النتيجة" },
] as const;

export const cardPromptsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["card-prompts", ...scopeKey(s)],
    queryFn: async () => {
      const r = await supabase.from("card_processing_prompts").select("stage, prompt, updated_at").eq("workspace_id", s.workspaceId).eq("system", s.system);
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
  });

export function useSaveCardPrompt(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { stage: number; prompt: string }) => {
      const r = await supabase.from("card_processing_prompts")
        .upsert({ workspace_id: s.workspaceId, system: s.system, stage: v.stage, prompt: v.prompt }, { onConflict: "workspace_id,system,stage" }).select("stage");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحفظ");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["card-prompts", ...scopeKey(s)] }),
  });
}

// Read-only description of the 7-stage customer reply engine (src/core/engine) + the owner's System Prompts for AI stages 1, 4, 6.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getReplyArchitecture } from "./reply-process.functions";
import { scopeKey, type Scope } from "./scope";
export { REPLY_STAGES, type ReplyStage } from "@/core/engine/architecture";

export const replyArchitectureQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["reply-prompts", ...scopeKey(s)],
    queryFn: () => getReplyArchitecture({ data: { workspaceId: s.workspaceId, system: s.system } }),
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

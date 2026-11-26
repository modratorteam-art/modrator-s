import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getCardProcessingArchitecture } from "./card-process.functions";
import { scopeKey, type Scope } from "./scope";
export { CARD_PROCESSING_STAGES, type CardProcessingStage } from "@/core/cards/architecture";

export const cardArchitectureQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["card-architecture", ...scopeKey(s)],
    queryFn: () => getCardProcessingArchitecture({ data: { workspaceId: s.workspaceId, system: s.system } }),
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
    onSuccess: () => qc.invalidateQueries({ queryKey: cardArchitectureQuery(s).queryKey }),
  });
}
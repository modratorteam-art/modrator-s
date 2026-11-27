import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { processGuidanceCard } from "./card-processing.functions";

export type CardRun = Database["public"]["Tables"]["card_processing_runs"]["Row"];
export const cardRunsQuery = (s: Scope) => queryOptions({
  queryKey: ["card-runs", ...scopeKey(s)],
  queryFn: async () => {
    const r = await supabase.from("card_processing_runs").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("created_at", { ascending: false });
    if (r.error) throw new Error(r.error.message); return r.data;
  },
  refetchInterval: (query) => query.state.data?.some((r) => r.status === "running") ? 1500 : false,
});
export function useProcessCard(s: Scope) {
  const fn = useServerFn(processGuidanceCard);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { text: string; media?: { kind: "image" | "audio"; path: string; mime: string }[]; title?: string; runId?: string; cardId?: string; expectedVersion?: number }) => fn({ data: { ...v, workspaceId: s.workspaceId, system: s.system } }),
    onSettled: () => Promise.all(["guidance", "guidance-card", "card-runs", "merge-info", "merge-issues"].map((key) => qc.invalidateQueries({ queryKey: [key, ...scopeKey(s)] }))),
  });
}
// Client hooks for automatic follow-up and moving old flows. Writes go through followup.functions.ts.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { cleanFollowup, type FollowupSettings } from "@/core/workflow/followup";
import { scopeKey, type Scope } from "./scope";
import { previewMigration, runMigration, saveFollowup, undoMigration } from "./followup.functions";

export const followupQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["followup", ...scopeKey(s)],
    queryFn: async () => {
      const r = await supabase.from("system_settings").select("followup_settings").eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return cleanFollowup(r.data?.followup_settings);
    },
  });

function useInvalidate(s: Scope) {
  const qc = useQueryClient();
  return () => Promise.all(["followup", "flows", "settings"].map((k) => qc.invalidateQueries({ queryKey: [k, ...scopeKey(s)] })));
}
const sc = (s: Scope) => ({ workspaceId: s.workspaceId, system: s.system });

export function useSaveFollowup(s: Scope) {
  const fn = useServerFn(saveFollowup); const inv = useInvalidate(s);
  return useMutation({ mutationFn: (v: FollowupSettings) => fn({ data: { ...sc(s), settings: { ...v } } }), onSuccess: inv });
}
export function usePreviewMigration(s: Scope) {
  const fn = useServerFn(previewMigration);
  return useMutation({ mutationFn: () => fn({ data: sc(s) }) });
}
export function useRunMigration(s: Scope) {
  const fn = useServerFn(runMigration); const inv = useInvalidate(s);
  return useMutation({ mutationFn: () => fn({ data: sc(s) }), onSuccess: inv });
}
export function useUndoMigration(s: Scope) {
  const fn = useServerFn(undoMigration); const inv = useInvalidate(s);
  return useMutation({ mutationFn: () => fn({ data: sc(s) }), onSuccess: inv });
}

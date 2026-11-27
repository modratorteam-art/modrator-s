// Client hooks for صفحة دمج المعلومات (merge_info_entries). RLS limits writes to owners/admins.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { subsectionId } from "@/core/cards/identifiers";

export type MergeInfoRow = Database["public"]["Tables"]["merge_info_entries"]["Row"];
export type MergeInfoDraft = Omit<MergeInfoRow, "id" | "workspace_id" | "system" | "created_at" | "updated_at"> & { id?: string };
export type MergeInfoPatch = Partial<Omit<MergeInfoDraft, "id">>;

export const emptyMergeInfo = (): MergeInfoDraft => ({
  section_name: "", section_id: "", subsection_name: "", subsection_id: "", info_name: "", info_id: "", info_value: "",
  use_when: "", do_not_use_when: "", usage_conditions: "", use_with_whom: "", do_not_use_with_whom: "", priority: "",
  status: "active", source_method: "ثابتة", notes: "", attachments: [],
});

export const mergeInfoQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["merge-info", ...scopeKey(s)],
    queryFn: async () => {
      const r = await supabase.from("merge_info_entries").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system)
        .order("section_name").order("subsection_name").order("info_name");
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
  });

export function useSaveMergeInfo(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...d }: MergeInfoDraft) => {
      const entries = await qc.ensureQueryData(mergeInfoQuery(s));
      d.subsection_id = subsectionId(d, entries.filter((entry) => entry.id !== id));
      const r = id
        ? await supabase.from("merge_info_entries").update(d).eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system)
        : await supabase.from("merge_info_entries").insert({ ...d, workspace_id: s.workspaceId, system: s.system });
      if (r.error) throw new Error(r.error.code === "23505" ? "المعرّف ده مستخدم قبل كده لمعلومة تانية" : r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["merge-info", ...scopeKey(s)] }),
  });
}

export function useDeleteMergeInfo(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("merge_info_entries").delete().eq("id", id).eq("workspace_id", s.workspaceId);
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["merge-info", ...scopeKey(s)] }),
  });
}

/** Report edits patch only the chosen field; database constraints still govern identifiers. */
export function useUpdateMergeInfo(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: MergeInfoPatch }) => {
      const r = await supabase.from("merge_info_entries").update(patch)
        .eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system).select("id").single();
      if (r.error) throw new Error(r.error.code === "23505" ? "المعرّف ده مستخدم قبل كده لمعلومة تانية" : r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["merge-info", ...scopeKey(s)] }),
  });
}

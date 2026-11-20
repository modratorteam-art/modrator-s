// Workspace-level knowledge (general policies / FAQ / rules), per workspace + system.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";

export type GeneralKnowledge = Database["public"]["Tables"]["workspace_knowledge"]["Row"];
export type KnowledgeKind = Database["public"]["Enums"]["knowledge_kind"];

export const generalKnowledgeQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["general-knowledge", ...scopeKey(s)],
    queryFn: async () => {
      const r = await supabase.from("workspace_knowledge").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("active", { ascending: false }).order("updated_at", { ascending: false });
      if (r.error) throw new Error(r.error.message);
      return r.data;
    },
  });

export function useSaveGeneralKnowledge(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (k: { id?: string; kind: KnowledgeKind; title: string; body: string; keywords: string[]; active?: boolean }) => {
      const fields = { kind: k.kind, title: k.title, body: k.body, keywords: k.keywords, ...(k.active != null ? { active: k.active } : {}) };
      const r = k.id
        ? await supabase.from("workspace_knowledge").update(fields).eq("id", k.id).eq("workspace_id", s.workspaceId).eq("system", s.system).select("id")
        : await supabase.from("workspace_knowledge").insert({ ...fields, workspace_id: s.workspaceId, system: s.system }).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["general-knowledge", ...scopeKey(s)] }),
  });
}

export function useToggleGeneralKnowledge(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; active: boolean }) => {
      const r = await supabase.from("workspace_knowledge").update({ active: v.active }).eq("id", v.id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["general-knowledge", ...scopeKey(s)] }),
  });
}

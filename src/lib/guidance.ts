// Client hooks for guidance cards. Writes go through guidance.functions.ts (conflict check on save).
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { createSituation, renameSituation, saveGuidanceCard } from "./guidance.functions";
import { uploadChatMedia } from "./media";
import type { Attachment } from "@/core/media";

export type GuidanceCardRow = Database["public"]["Tables"]["guidance_cards"]["Row"];
export type SituationRow = Database["public"]["Tables"]["guidance_situations"]["Row"];

export const guidanceQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["guidance", ...scopeKey(s)],
    queryFn: async () => {
      const [c, st] = await Promise.all([
        supabase.from("guidance_cards").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).in("status", ["active", "inactive"]).order("created_at", { ascending: true }),
        supabase.from("guidance_situations").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("name"),
      ]);
      if (c.error) throw new Error(c.error.message);
      if (st.error) throw new Error(st.error.message);
      return { cards: c.data, situations: st.data };
    },
  });

/** Read one guidance card, including archived cards, for an owner-reviewed assistant suggestion. */
export const guidanceCardQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["guidance-card", ...scopeKey(s), id],
    queryFn: async (): Promise<GuidanceCardRow> => {
      const r = await supabase.from("guidance_cards").select("*")
        .eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      if (!r.data) throw new Error("البطاقة المقترحة لم تعد متاحة في بيانات الحساب");
      return r.data;
    },
  });

export function useCreateSituation(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(createSituation);
  return useMutation({ mutationFn: (name: string) => fn({ data: { workspaceId: s.workspaceId, system: s.system, name } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }) });
}

/** Card form = title (the situation calling for action) · description · applies to · don't · status · resolve conflict. */
export type CardDraft = { id?: string; title: string; description: string; item_ids: string[]; dont_text: string; status: "active" | "inactive"; resolve_text: string | null; do_media?: Attachment[]; dont_media?: Attachment[] };
export const uploadGuidanceMedia = (s: Scope, file: Blob) => uploadChatMedia(s.workspaceId, `guidance/${s.system}`, file);
export function useSaveGuidanceCard(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(saveGuidanceCard);
  return useMutation({
    mutationFn: (v: CardDraft & { acknowledgeWarnings?: boolean }) => fn({ data: { ...v, workspaceId: s.workspaceId, system: s.system, acknowledgeWarnings: v.acknowledgeWarnings ?? false } }),
    onSuccess: (r) => { if (r.saved) qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }); },
  });
}

/** Permanent delete (owner/admin); the database keeps an audit-log entry. */
export function useDeleteGuidanceCard(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("guidance_cards").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }),
  });
}

/** Archive = hide but keep (for audit and past decisions). */
export function useArchiveGuidanceCard(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("guidance_cards").update({ status: "archived" }).eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }),
  });
}

export function useRenameSituation(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(renameSituation);
  return useMutation({ mutationFn: (v: { id: string; name: string }) => fn({ data: { workspaceId: s.workspaceId, system: s.system, ...v } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }) });
}

/** Active cards guide the AI; inactive cards are kept but ignored by the engine. */
export function useSetGuidanceCardActive(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; active: boolean }) => {
      const r = await supabase.from("guidance_cards").update({ status: v.active ? "active" : "inactive" }).eq("id", v.id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }),
  });
}

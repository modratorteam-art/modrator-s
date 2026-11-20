// Catalog (services/products), variants, knowledge, audit log, learning cases.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";

type T = Database["public"]["Tables"];
export type CatalogItem = T["catalog_items"]["Row"];
export type ItemVariant = T["item_variants"]["Row"];
export type ItemKnowledge = T["item_knowledge"]["Row"];
export type KnowledgeKind = Database["public"]["Enums"]["knowledge_kind"];
export type ItemStatus = Database["public"]["Enums"]["item_status"];
export type LearningCase = T["learning_cases"]["Row"];

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const catalogListQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["catalog", ...scopeKey(s)],
    queryFn: async () =>
      must(
        await supabase
          .from("catalog_items")
          .select("*, item_variants(name, price, status)")
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("updated_at", { ascending: false }),
      ),
  });

export const catalogItemQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["catalog", ...scopeKey(s), id],
    queryFn: async () => {
      const [item, variants, knowledge] = await Promise.all([
        supabase.from("catalog_items").select("*").eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle(),
        supabase.from("item_variants").select("*").eq("item_id", id).order("created_at"),
        supabase.from("item_knowledge").select("*").eq("item_id", id).order("created_at"),
      ]);
      return { item: must(item), variants: must(variants), knowledge: must(knowledge) };
    },
  });

export const itemAuditQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["catalog", ...scopeKey(s), id, "audit"],
    queryFn: async () =>
      must(await supabase.from("item_audit_log").select("*").eq("item_id", id).order("created_at", { ascending: false }).limit(50)),
  });

export const learningCasesQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["catalog", ...scopeKey(s), id, "learning"],
    queryFn: async () =>
      must(
        await supabase
          .from("learning_cases")
          .select("*")
          .eq("item_id", id)
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("created_at", { ascending: false }),
      ),
  });

export interface ItemInput {
  name: string;
  summary?: string | null;
  description?: string | null;
  price?: number | null;
  currency?: string;
  image_url?: string | null;
  image_urls?: string[];
  status?: ItemStatus;
  attributes?: Record<string, string>;
  ai_settings?: Record<string, string>;
}

export function useSaveItem(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: ItemInput }) => {
      if (id) {
        return must(await supabase.from("catalog_items").update(input).eq("id", id).select().single());
      }
      return must(
        await supabase
          .from("catalog_items")
          .insert({ ...input, workspace_id: s.workspaceId, system: s.system, created_by: s.userId })
          .select()
          .single(),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s)] }),
  });
}

/** Permanent delete (owner/admin): variants, FAQs and fields go with it; guidance cards drop it from their scope. */
export function useDeleteItem(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = must(await supabase.from("catalog_items").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s)] }); qc.invalidateQueries({ queryKey: ["guidance", ...scopeKey(s)] }); qc.invalidateQueries({ queryKey: ["dashboard", ...scopeKey(s)] }); },
  });
}

export function useSaveVariant(s: Scope, itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string; name: string; price: number | null; notes: string | null; attributes?: Record<string, string> }) => {
      const attributes = v.attributes ?? {};
      if (v.id) must(await supabase.from("item_variants").update({ name: v.name, price: v.price, notes: v.notes, attributes }).eq("id", v.id));
      else
        must(
          await supabase.from("item_variants").insert({
            name: v.name, price: v.price, notes: v.notes, attributes, item_id: itemId, workspace_id: s.workspaceId, system: s.system,
          }),
        );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s), itemId] }),
  });
}

export function useDeleteVariant(s: Scope, itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => void must(await supabase.from("item_variants").delete().eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s), itemId] }),
  });
}

export function useSaveKnowledge(s: Scope, itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (k: { id?: string; kind: KnowledgeKind; title: string; body: string }) => {
      if (k.id) { must(await supabase.from("item_knowledge").update({ title: k.title, body: k.body }).eq("id", k.id)); return k.id; }
      const row = must(
        await supabase.from("item_knowledge").insert({
          kind: k.kind, title: k.title, body: k.body, item_id: itemId, workspace_id: s.workspaceId, system: s.system,
        }).select("id").single(),
      );
      return (row as { id: string }).id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s), itemId] }),
  });
}

export function useDeleteKnowledge(s: Scope, itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => void must(await supabase.from("item_knowledge").delete().eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s), itemId] }),
  });
}

export function useReviewCase(s: Scope, itemId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (r: { id: string; review_status: LearningCase["review_status"]; edited_reply?: string | null }) =>
      void must(
        await supabase
          .from("learning_cases")
          .update({ review_status: r.review_status, edited_reply: r.edited_reply ?? null })
          .eq("id", r.id),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s), itemId, "learning"] }),
  });
}

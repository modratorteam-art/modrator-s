// Account policies + cross-sell/up-sell offers, scoped by workspace + system.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";

export type Policy = Database["public"]["Tables"]["account_policies"]["Row"];
export type ShippingRate = Database["public"]["Tables"]["shipping_rates"]["Row"];
export type Recommendation = Database["public"]["Tables"]["product_recommendations"]["Row"];

const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

export const policiesQuery = (s: Scope) => queryOptions({
  queryKey: ["account-policies", ...scopeKey(s)],
  queryFn: async () => {
    const r = await supabase.from("account_policies").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system);
    fail(r.error); return r.data ?? [];
  },
});

export function useSavePolicy(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { policy_key: string; title: string; content: string; active: boolean }) => {
      const r = await supabase.from("account_policies").upsert({ ...p, workspace_id: s.workspaceId, system: s.system }, { onConflict: "workspace_id,system,policy_key" }).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["account-policies", ...scopeKey(s)] }),
  });
}

/** Removes the policy text entirely (the AI stops using it). */
export function useDeletePolicy(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("account_policies").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["account-policies", ...scopeKey(s)] }),
  });
}

export const recommendationsQuery = (s: Scope) => queryOptions({
  queryKey: ["recommendations", ...scopeKey(s)],
  queryFn: async () => {
    const r = await supabase.from("product_recommendations").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("created_at", { ascending: false });
    fail(r.error); return r.data ?? [];
  },
});

export type RecInput = { id?: string | undefined } & Omit<Database["public"]["Tables"]["product_recommendations"]["Insert"], "workspace_id" | "system" | "id">;

export function useSaveRecommendation(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: RecInput) => {
      const { id, ...f } = v;
      const r = id
        ? await supabase.from("product_recommendations").update(f).eq("id", id).eq("workspace_id", s.workspaceId).select("id")
        : await supabase.from("product_recommendations").insert({ ...f, workspace_id: s.workspaceId, system: s.system }).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
      return r.data[0]!.id as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recommendations", ...scopeKey(s)] }),
  });
}

export function useDeleteRecommendation(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("product_recommendations").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recommendations", ...scopeKey(s)] }),
  });
}

export const shippingRatesQuery = (s: Scope) => queryOptions({
  queryKey: ["shipping-rates", ...scopeKey(s)],
  queryFn: async () => {
    const r = await supabase.from("shipping_rates").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("region");
    fail(r.error); return r.data ?? [];
  },
});

export function useSaveShippingRate(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string; region: string; price: number }) => {
      const r = v.id
        ? await supabase.from("shipping_rates").update({ region: v.region, price: v.price }).eq("id", v.id).eq("workspace_id", s.workspaceId).select("id")
        : await supabase.from("shipping_rates").insert({ region: v.region, price: v.price, workspace_id: s.workspaceId, system: s.system }).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["shipping-rates", ...scopeKey(s)] }),
  });
}

export function useDeleteShippingRate(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("shipping_rates").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      fail(r.error); if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["shipping-rates", ...scopeKey(s)] }),
  });
}

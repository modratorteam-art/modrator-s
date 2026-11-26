// Shipping rates, scoped by workspace + system.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";

export type ShippingRate = Database["public"]["Tables"]["shipping_rates"]["Row"];

const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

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

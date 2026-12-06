import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scopeKey, type Scope } from "./scope";

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const dafterMerchantQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["dafter-merchant-profile", ...scopeKey(s)],
    enabled: s.system === "ecommerce",
    queryFn: async () =>
      must(
        await supabase
          .from("workspaces")
          .select("dafter_merchant_id,dafter_merchant_name,dafter_merchant_phone")
          .eq("id", s.workspaceId)
          .single(),
      ),
  });

export function useSaveDafterMerchant(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { merchant_id: string; name: string; phone: string }) => {
      if (!v.name.trim() || !v.phone.trim()) throw new Error("أدخل اسم التاجر ورقم هاتفه");
      return must(
        await supabase
          .from("workspaces")
          .update({
            dafter_merchant_id: v.merchant_id.trim() || null,
            dafter_merchant_name: v.name.trim(),
            dafter_merchant_phone: v.phone.trim(),
          })
          .eq("id", s.workspaceId)
          .select("id")
          .single(),
      );
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["dafter-merchant-profile", ...scopeKey(s)] }),
  });
}

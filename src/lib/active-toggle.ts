import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Scope } from "./scope";

export type ActiveSource = "merge_info_entries" | "catalog_items" | "customers" | "orders" | "bookings";

/** Patch that switches a record in/out of AI replies; each source keeps its own native field. */
export function activePatch(source: ActiveSource, on: boolean): Record<string, unknown> {
  switch (source) {
    case "merge_info_entries": return { status: on ? "active" : "inactive" };
    case "catalog_items": return { status: on ? "active" : "draft" };
    case "customers": return { status: on ? "active" : "archived" };
    default: return { is_active: on };
  }
}

/** One-click switch for whether the reply engine may read a record; refreshes every workspace query. */
export function useToggleActive(s: Scope, source: ActiveSource) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, on }: { id: string; on: boolean }) => {
      const { data, error } = await supabase.from(source).update(activePatch(source, on) as never)
        .eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSettled: () => qc.invalidateQueries(),
  });
}

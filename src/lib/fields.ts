// Client hooks for account-defined data fields and their per-item / per-variant values (RLS-scoped).
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { normalizeFieldValue, validateFieldDef } from "@/core/registry/fields";

export type DataField = Database["public"]["Tables"]["data_fields"]["Row"];
export type FieldValue = { id: string; field_id: string; value: string; owner_id: string };

export const dataFieldsQuery = (s: Scope) => queryOptions({
  queryKey: ["data-fields", ...scopeKey(s)],
  queryFn: async (): Promise<DataField[]> => {
    const r = await supabase.from("data_fields").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("sort_order").order("created_at");
    if (r.error) throw new Error(r.error.message);
    return r.data;
  },
});

export const fieldValuesQuery = (s: Scope, itemId: string, variantIds: string[]) => queryOptions({
  queryKey: ["field-values", itemId, variantIds.join(","), ...scopeKey(s)],
  queryFn: async () => {
    const [iv, vv] = await Promise.all([
      supabase.from("item_field_values").select("id, field_id, value, item_id").eq("workspace_id", s.workspaceId).eq("item_id", itemId),
      variantIds.length ? supabase.from("variant_field_values").select("id, field_id, value, variant_id").eq("workspace_id", s.workspaceId).in("variant_id", variantIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (iv.error) throw new Error(iv.error.message);
    if (vv.error) throw new Error(vv.error.message);
    const item: FieldValue[] = (iv.data ?? []).map((x) => ({ id: x.id, field_id: x.field_id, value: x.value, owner_id: x.item_id }));
    const variant: FieldValue[] = ((vv.data ?? []) as { id: string; field_id: string; value: string; variant_id: string }[]).map((x) => ({ id: x.id, field_id: x.field_id, value: x.value, owner_id: x.variant_id }));
    return { item, variant };
  },
});

export function useSaveDataField(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id?: string; scope: string; field_key: string; label: string; description: string | null; data_type: string }) => {
      const e = validateFieldDef({ key: v.field_key, label: v.label, scope: v.scope, data_type: v.data_type });
      if (e) throw new Error(e);
      const r = v.id
        ? await supabase.from("data_fields").update({ label: v.label.trim(), description: v.description, data_type: v.data_type }).eq("id", v.id).eq("workspace_id", s.workspaceId).select("id")
        : await supabase.from("data_fields").insert({ workspace_id: s.workspaceId, system: s.system, scope: v.scope, field_key: v.field_key, label: v.label.trim(), description: v.description, data_type: v.data_type }).select("id");
      if (r.error) throw new Error(r.error.code === "23505" ? "يوجد خانة بنفس المعرّف في هذا النطاق" : r.error.code === "42501" ? "لا تملك صلاحية الحفظ" : r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحفظ");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-fields"] }),
  });
}

export function useSetDataFieldActive(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; active: boolean }) => {
      const r = await supabase.from("data_fields").update({ active: v.active }).eq("id", v.id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["data-fields"] }),
  });
}

/** Upsert (or clear with empty value) one field value for an item or a variant. */
export function useSaveFieldValue(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { scope: "item" | "variant"; ownerId: string; field: DataField; value: string }) => {
      const table = v.scope === "item" ? "item_field_values" : "variant_field_values";
      const col = v.scope === "item" ? "item_id" : "variant_id";
      if (!v.value.trim()) {
        const r = v.scope === "item"
          ? await supabase.from("item_field_values").delete().eq("workspace_id", s.workspaceId).eq("item_id", v.ownerId).eq("field_id", v.field.id)
          : await supabase.from("variant_field_values").delete().eq("workspace_id", s.workspaceId).eq("variant_id", v.ownerId).eq("field_id", v.field.id);
        if (r.error) throw new Error(r.error.message);
        return;
      }
      const n = normalizeFieldValue(v.field.data_type, v.value);
      if (!n.ok) throw new Error(n.error);
      const row = { workspace_id: s.workspaceId, system: s.system, field_id: v.field.id, value: n.value, [col]: v.ownerId };
      const r = await supabase.from(table).upsert(row as never, { onConflict: `${col},field_id` }).select("id");
      if (r.error) throw new Error(r.error.code === "42501" ? "لا تملك صلاحية الحفظ" : r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["field-values"] }),
  });
}

// ---------- Generic per-form values (every form scope) ----------
type AnyScope = "item" | "variant" | "customer" | "order" | "guidance" | "offer" | "faq";
const target = (scope: AnyScope) => scope === "item" ? { table: "item_field_values", col: "item_id" }
  : scope === "variant" ? { table: "variant_field_values", col: "variant_id" }
  : { table: "record_field_values", col: "record_id" };
// record_field_values is newer than the generated types.
const anyDb = supabase as unknown as { from: (t: string) => any };

/** Values of one record for one form scope, keyed by field id. */
export const recordValuesQuery = (s: Scope, scope: AnyScope, recordId: string | null | undefined) => queryOptions({
  queryKey: ["field-values", "record", scope, recordId ?? "new", ...scopeKey(s)],
  enabled: !!recordId,
  queryFn: async (): Promise<Record<string, string>> => {
    const t = target(scope);
    const r = await anyDb.from(t.table).select("field_id, value").eq("workspace_id", s.workspaceId).eq(t.col, recordId);
    if (r.error) throw new Error(r.error.message);
    return Object.fromEntries(((r.data ?? []) as { field_id: string; value: string }[]).map((x) => [x.field_id, x.value]));
  },
});

/** Persist all custom values of one record (empty clears). */
export function useSaveRecordValues(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { scope: AnyScope; recordId: string; fields: DataField[]; values: Record<string, string>; before?: Record<string, string> }) => {
      const t = target(v.scope);
      for (const f of v.fields) {
        const raw = v.values[f.id] ?? "";
        if (v.before && (v.before[f.id] ?? "") === raw) continue;
        if (!raw.trim()) {
          const r = await anyDb.from(t.table).delete().eq("workspace_id", s.workspaceId).eq(t.col, v.recordId).eq("field_id", f.id);
          if (r.error) throw new Error(r.error.message);
          continue;
        }
        const n = normalizeFieldValue(f.data_type, raw);
        if (!n.ok) throw new Error(`«${f.label}»: ${n.error}`);
        const row: Record<string, unknown> = { workspace_id: s.workspaceId, system: s.system, field_id: f.id, value: n.value, [t.col]: v.recordId };
        if (t.table === "record_field_values") row["scope"] = v.scope;
        const r = await anyDb.from(t.table).upsert(row, { onConflict: `${t.col},field_id` }).select("id");
        if (r.error) throw new Error(r.error.code === "42501" ? "لا تملك صلاحية الحفظ" : r.error.message);
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["field-values"] }),
  });
}

export function useDeleteDataField(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("data_fields").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["data-fields"] }); qc.invalidateQueries({ queryKey: ["field-values"] }); },
  });
}

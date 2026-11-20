// Orders/bookings (manual edit/delete for owner/admin), flows, system settings, dashboard counts, workspace members.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { manualStatusPatch } from "./manual-edit";

type T = Database["public"]["Tables"];
export type Flow = T["flows"]["Row"];
export type SystemSettings = T["system_settings"]["Row"];

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const ordersQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["orders", ...scopeKey(s)],
    enabled: s.system === "ecommerce",
    queryFn: async () =>
      must(
        await supabase
          .from("orders")
          .select("*, customers(id, name), order_items(id, item_name, quantity, unit_price)")
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("created_at", { ascending: false }),
      ),
  });

export const bookingsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["bookings", ...scopeKey(s)],
    enabled: s.system === "services",
    queryFn: async () =>
      must(
        await supabase
          .from("bookings")
          .select("*, customers(id, name), catalog_items(id, name)")
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("scheduled_at", { ascending: true, nullsFirst: false }),
      ),
  });

type OrderStatus = Database["public"]["Enums"]["order_status"];
type BookingStatus = Database["public"]["Enums"]["booking_status"];

function invalidateOps(qc: ReturnType<typeof useQueryClient>, s: Scope) {
  qc.invalidateQueries({ queryKey: ["orders", ...scopeKey(s)] });
  qc.invalidateQueries({ queryKey: ["bookings", ...scopeKey(s)] });
  qc.invalidateQueries({ queryKey: ["customers", ...scopeKey(s)] });
  qc.invalidateQueries({ queryKey: ["dashboard", ...scopeKey(s)] });
}

export function useUpdateOrder(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; prevStatus: OrderStatus; status: OrderStatus; reference: string | null; total: number | null }) => {
      const rows = must(await supabase.from("orders").update({ ...manualStatusPatch(v.prevStatus, v.status), reference: v.reference, total: v.total })
        .eq("id", v.id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

export function useUpdateBooking(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; prevStatus: BookingStatus; status: BookingStatus; scheduled_at: string | null; notes: string | null }) => {
      const rows = must(await supabase.from("bookings").update({ ...manualStatusPatch(v.prevStatus, v.status), scheduled_at: v.scheduled_at, notes: v.notes })
        .eq("id", v.id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

export function useDeleteOperation(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const table = s.system === "ecommerce" ? "orders" : "bookings";
      const rows = must(await supabase.from(table).delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

export const flowsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["flows", ...scopeKey(s)],
    queryFn: async () =>
      must(await supabase.from("flows").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("updated_at", { ascending: false })),
  });

export function useSaveFlow(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: Partial<Pick<Flow, "name" | "description" | "status" | "item_id">> }) => {
      if (id) must(await supabase.from("flows").update(input).eq("id", id));
      else must(await supabase.from("flows").insert({ name: input.name ?? "", description: input.description ?? null, item_id: input.item_id ?? null, workspace_id: s.workspaceId, system: s.system }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["flows", ...scopeKey(s)] }),
  });
}

export const settingsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["settings", ...scopeKey(s)],
    queryFn: async () =>
      must(await supabase.from("system_settings").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle()),
  });

export function useSaveSettings(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: Partial<Pick<SystemSettings, "ai_tone" | "ai_language" | "ai_instructions" | "auto_reply_enabled" | "handoff_rules" | "default_shipping_fee">>) =>
      void must(
        await supabase.from("system_settings").upsert({ ...v, workspace_id: s.workspaceId, system: s.system }, { onConflict: "workspace_id,system" }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", ...scopeKey(s)] }),
  });
}

export const membersQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["members", s.workspaceId],
    queryFn: async () =>
      must(await supabase.from("workspace_members").select("id, user_id, role, status").eq("workspace_id", s.workspaceId)),
  });

export function useSaveDisplayName(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (display_name: string) => void must(await supabase.from("profiles").update({ display_name }).eq("id", userId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["account"] }),
  });
}

async function count(table: "conversations" | "orders" | "bookings" | "customers" | "catalog_items", s: Scope, f?: (q: any) => any) {
  let q = supabase.from(table).select("id", { count: "exact", head: true }).eq("workspace_id", s.workspaceId).eq("system", s.system);
  if (table === "conversations" || table === "customers" || table === "orders") q = (q as any).eq("is_test", false); // test data never counts
  if (f) q = f(q);
  const { count: c, error } = await q;
  if (error) throw new Error(error.message);
  return c ?? 0;
}

export const dashboardQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["dashboard", ...scopeKey(s)],
    queryFn: async () => {
      const opsTable = s.system === "ecommerce" ? "orders" : "bookings";
      const [conversations, open, needsHuman, unread, ops, opsPending, customers, items] = await Promise.all([
        count("conversations", s),
        count("conversations", s, (q) => q.eq("status", "open")),
        count("conversations", s, (q) => q.eq("status", "needs_human")),
        count("conversations", s, (q) => q.gt("unread_count", 0)),
        count(opsTable, s),
        count(opsTable, s, (q) => q.eq("status", "pending")),
        count("customers", s, (q) => q.eq("status", "active")),
        count("catalog_items", s, (q) => q.neq("status", "archived")),
      ]);
      const un = await supabase.from("reply_drafts").select("id, conversations!inner(id)", { count: "exact", head: true })
        .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("origin", "engine").in("mode", ["held", "human"]).eq("status", "draft").not("message_id", "is", null);
      if (un.error) throw new Error(un.error.message);
      return { conversations, open, needsHuman, unread, ops, opsPending, customers, items, unanswered: un.count ?? 0 };
    },
  });

/** Questions the system held back (no reply sent) because it didn't know what to say; still awaiting a human. */
export const unansweredQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["unanswered", ...scopeKey(s)],
    queryFn: async () =>
      must(
        await supabase.from("reply_drafts")
          .select("id, hold_reason, created_at, conversation_id, messages(body), conversations!inner(is_test, customers(name))")
          .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("origin", "engine").in("mode", ["held", "human"]).eq("status", "draft").not("message_id", "is", null)
          .order("created_at", { ascending: false }).limit(200),
      ),
  });

/** Mark a held draft as resolved ("تم الحل") — cancels it so it leaves the unanswered list. */
export function useResolveUnanswered(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      void must(await supabase.from("reply_drafts").update({ status: "cancelled" }).eq("id", id).eq("status", "draft")),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["unanswered", ...scopeKey(s)] });
      qc.invalidateQueries({ queryKey: ["dashboard", ...scopeKey(s)] });
    },
  });
}

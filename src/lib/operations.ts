// Orders/bookings (manual edit/delete for owner/admin), system settings, dashboard counts, workspace members.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { manualStatusPatch } from "./manual-edit";
import { clearDeletedOrder } from "@/core/engine/records";

type T = Database["public"]["Tables"];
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

export type OrderEdit = {
  id: string;
  prevStatus: OrderStatus;
  order: Pick<T["orders"]["Update"], "reference" | "recipient_name" | "phone" | "shipping_address" | "shipping_city" | "shipping_amount" | "notes" | "subtotal" | "total"> & { status: OrderStatus };
  lines: { id: string; quantity: number; unit_price: number | null }[];
  removedLines: string[];
};

/** Full manual order edit (owner/admin; RLS enforces it): lines first, then the order row with recomputed money. */
export function useUpdateOrder(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: OrderEdit) => {
      for (const l of v.lines) {
        const total_price = l.unit_price == null ? null : Math.round(l.quantity * l.unit_price * 100) / 100;
        const r = must(await supabase.from("order_items").update({ quantity: l.quantity, unit_price: l.unit_price, total_price })
          .eq("id", l.id).eq("order_id", v.id).eq("workspace_id", s.workspaceId).select("id"));
        if (!r?.length) throw new Error("لا تملك صلاحية التعديل");
      }
      if (v.removedLines.length) {
        must(await supabase.from("order_items").delete().in("id", v.removedLines).eq("order_id", v.id).eq("workspace_id", s.workspaceId));
      }
      const { status, ...rest } = v.order;
      const rows = must(await supabase.from("orders").update({ ...manualStatusPatch(v.prevStatus, status), ...rest })
        .eq("id", v.id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية التعديل");
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

/** Applies a planned CSV status import; each row only changes if the order still has the status the file was planned against. */
export function useImportOrderStatuses(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (changes: { id: string; from: OrderStatus; to: OrderStatus }[]) => {
      let applied = 0, failed = 0;
      for (const c of changes) {
        const r = await supabase.from("orders").update(manualStatusPatch(c.from, c.to))
          .eq("id", c.id).eq("workspace_id", s.workspaceId).eq("status", c.from).select("id");
        if (r.error || !r.data?.length) failed++; else applied++;
      }
      return { applied, failed };
    },
    onSettled: () => invalidateOps(qc, s),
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

/** After a manual order delete, clear the order from the conversation's memory so the AI can't "remember" it. Best effort. */
async function forgetDeletedOrder(s: Scope, o: { conversation_id: string | null; customer_id: string | null }) {
  try {
    let convIds = o.conversation_id ? [o.conversation_id] : [];
    if (o.customer_id) {
      const c = await supabase.from("conversations").select("id").eq("workspace_id", s.workspaceId).eq("customer_id", o.customer_id);
      convIds = [...new Set([...convIds, ...(c.data ?? []).map((r) => r.id)])];
    }
    for (const cid of convIds) {
      await supabase.from("conversations").update({ order_draft: {} }).eq("id", cid).eq("workspace_id", s.workspaceId);
      const ev = await supabase.from("engine_events").select("id, payload").eq("conversation_id", cid).eq("workspace_id", s.workspaceId)
        .not("payload->conversation_state", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      const payload = ev.data?.payload as Record<string, unknown> | null | undefined;
      const cleared = clearDeletedOrder(payload?.["conversation_state"] as Parameters<typeof clearDeletedOrder>[0]);
      if (ev.data && payload && cleared) {
        await supabase.from("engine_events").update({ payload: { ...payload, conversation_state: cleared } as never }).eq("id", ev.data.id);
      }
    }
  } catch (e) {
    console.error("forgetDeletedOrder failed", e);
  }
}

export function useDeleteOperation(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const table = s.system === "ecommerce" ? "orders" : "bookings";
      const rows = must(await supabase.from(table).delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id, conversation_id, customer_id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
      if (s.system === "ecommerce") await forgetDeletedOrder(s, rows[0] as { conversation_id: string | null; customer_id: string | null });
    },
    onSuccess: () => invalidateOps(qc, s),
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
    queryFn: async () => {
      const rows = must(
        await supabase.from("reply_drafts")
          .select("id, hold_reason, created_at, conversation_id, messages(body), conversations!inner(is_test, customers(name))")
          .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("origin", "engine").in("mode", ["held", "human"]).eq("status", "draft").not("message_id", "is", null)
          .order("created_at", { ascending: false }).limit(200),
      );
      // Questions being approved in the background are no longer waiting for a human.
      const now = new Date();
      return rows ?? [];
    },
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

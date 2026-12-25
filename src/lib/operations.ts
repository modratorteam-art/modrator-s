// Orders/bookings (manual edit/delete for owner/admin), system settings, dashboard counts, workspace members.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { manualStatusPatch } from "./manual-edit";
import { syncOrderWithDafter } from "./dafter-sync.functions";

/** Trigger: every saved order change is pushed to Dafter at once (no scheduler). A workspace without an
 *  active Dafter link simply fails quietly here; the outbox keeps any failed attempt for the next trigger. */
function pushOrderChange(workspaceId: string, orderId: string) {
  void syncOrderWithDafter({ data: { workspaceId, orderId } }).catch(() => null);
}

type T = Database["public"]["Tables"];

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
          .select(
            "*, customers(id, name, alternate_phone), order_items(id, item_name, quantity, unit_price, total_price, notes)",
          )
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

/** Read saved custom values only when an order is copied; keep workspace/system isolation. */
export async function orderCopyFields(s: Scope, orderId: string) {
  const [fields, values] = await Promise.all([
    supabase
      .from("data_fields")
      .select("id, label")
      .eq("workspace_id", s.workspaceId)
      .eq("system", s.system)
      .eq("scope", "order")
      .order("sort_order")
      .order("created_at"),
    supabase
      .from("record_field_values")
      .select("field_id, value")
      .eq("workspace_id", s.workspaceId)
      .eq("system", s.system)
      .eq("scope", "order")
      .eq("record_id", orderId),
  ]);
  const definitions = must(fields) ?? [];
  const saved = new Map((must(values) ?? []).map((value) => [value.field_id, value.value]));
  return definitions.flatMap((field) => {
    const value = saved.get(field.id);
    return value?.trim() ? [{ label: field.label, value }] : [];
  });
}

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
  order: Pick<
    T["orders"]["Update"],
    | "reference"
    | "recipient_name"
    | "phone"
    | "shipping_address"
    | "shipping_city"
    | "shipping_amount"
    | "notes"
    | "subtotal"
    | "total"
  > & { status: OrderStatus };
  lines: { id: string; quantity: number; unit_price: number | null }[];
  removedLines: string[];
};

/** Full manual order edit (owner/admin; RLS enforces it): lines first, then the order row with recomputed money. */
export function useUpdateOrder(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: OrderEdit) => {
      for (const l of v.lines) {
        const total_price =
          l.unit_price == null ? null : Math.round(l.quantity * l.unit_price * 100) / 100;
        const r = must(
          await supabase
            .from("order_items")
            .update({ quantity: l.quantity, unit_price: l.unit_price, total_price })
            .eq("id", l.id)
            .eq("order_id", v.id)
            .eq("workspace_id", s.workspaceId)
            .select("id"),
        );
        if (!r?.length) throw new Error("لا تملك صلاحية التعديل");
      }
      if (v.removedLines.length) {
        must(
          await supabase
            .from("order_items")
            .delete()
            .in("id", v.removedLines)
            .eq("order_id", v.id)
            .eq("workspace_id", s.workspaceId),
        );
      }
      const { status, ...rest } = v.order;
      const rows = must(
        await supabase
          .from("orders")
          .update({
            ...manualStatusPatch(v.prevStatus, status),
            ...rest,
            shipping_amount: v.order.shipping_amount ?? 0,
          })
          .eq("id", v.id)
          .eq("workspace_id", s.workspaceId)
          .select("id"),
      );
      if (!rows?.length) throw new Error("لا تملك صلاحية التعديل");
      pushOrderChange(s.workspaceId, v.id);
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

/** Updates only the order status using manualStatusPatch without overwriting shipping_amount or other fields. */
export function useUpdateOrderStatus(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; prevStatus: OrderStatus; status: OrderStatus }) => {
      const rows = must(
        await supabase
          .from("orders")
          .update(manualStatusPatch(v.prevStatus, v.status))
          .eq("id", v.id)
          .eq("workspace_id", s.workspaceId)
          .select("id"),
      );
      if (!rows?.length) throw new Error("لا تملك صلاحية التعديل");
      pushOrderChange(s.workspaceId, v.id);
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

/** Applies a planned CSV status import; each row only changes if the order still has the status the file was planned against. */
export function useImportOrderStatuses(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (changes: { id: string; from: OrderStatus; to: OrderStatus }[]) => {
      let applied = 0,
        failed = 0;
      for (const c of changes) {
        const r = await supabase
          .from("orders")
          .update(manualStatusPatch(c.from, c.to))
          .eq("id", c.id)
          .eq("workspace_id", s.workspaceId)
          .eq("status", c.from)
          .select("id");
        if (r.error || !r.data?.length) failed++;
        else {
          applied++;
          pushOrderChange(s.workspaceId, c.id);
        }
      }
      return { applied, failed };
    },
    onSettled: () => invalidateOps(qc, s),
  });
}

export function useUpdateBooking(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      id: string;
      prevStatus: BookingStatus;
      status: BookingStatus;
      scheduled_at: string | null;
      notes: string | null;
    }) => {
      const rows = must(
        await supabase
          .from("bookings")
          .update({
            ...manualStatusPatch(v.prevStatus, v.status),
            scheduled_at: v.scheduled_at,
            notes: v.notes,
          })
          .eq("id", v.id)
          .eq("workspace_id", s.workspaceId)
          .select("id"),
      );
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
      const rows = must(
        await supabase
          .from(table)
          .delete()
          .eq("id", id)
          .eq("workspace_id", s.workspaceId)
          .select("id, conversation_id, customer_id"),
      );
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => invalidateOps(qc, s),
  });
}

export const membersQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["members", s.workspaceId],
    queryFn: async () =>
      must(
        await supabase
          .from("workspace_members")
          .select("id, user_id, role, status")
          .eq("workspace_id", s.workspaceId),
      ),
  });

export function useSaveDisplayName(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (display_name: string) =>
      void must(await supabase.from("profiles").update({ display_name }).eq("id", userId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["account"] }),
  });
}

type CountFilter = {
  column: "status" | "unread_count";
  operator: "eq" | "gt" | "neq";
  value: string | number;
};
async function count(
  table: "conversations" | "orders" | "bookings" | "customers" | "catalog_items",
  s: Scope,
  filter?: CountFilter,
) {
  let q = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", s.workspaceId)
    .eq("system", s.system);
  if (filter) {
    const query = q as unknown as {
      eq: (column: string, value: string | number) => typeof q;
      gt: (column: string, value: string | number) => typeof q;
      neq: (column: string, value: string | number) => typeof q;
    };
    q = query[filter.operator](filter.column, filter.value);
  }
  const { count: c, error } = await q;
  if (error) throw new Error(error.message);
  return c ?? 0;
}

export const dashboardQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["dashboard", ...scopeKey(s)],
    queryFn: async () => {
      const opsTable = s.system === "ecommerce" ? "orders" : "bookings";
      const [conversations, open, needsHuman, unread, ops, opsPending, customers, items] =
        await Promise.all([
          count("conversations", s),
          count("conversations", s, { column: "status", operator: "eq", value: "open" }),
          count("conversations", s, { column: "status", operator: "eq", value: "needs_human" }),
          count("conversations", s, { column: "unread_count", operator: "gt", value: 0 }),
          count(opsTable, s),
          count(opsTable, s, { column: "status", operator: "eq", value: "pending" }),
          count("customers", s, { column: "status", operator: "eq", value: "active" }),
          count("catalog_items", s, { column: "status", operator: "neq", value: "archived" }),
        ]);
      return { conversations, open, needsHuman, unread, ops, opsPending, customers, items };
    },
  });

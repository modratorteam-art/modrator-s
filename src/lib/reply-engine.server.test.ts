import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { runReplyStages } from "./reply-engine.server";

const ai = vi.hoisted(() => ({ understandMessage: vi.fn(), decideAction: vi.fn(), draftFinalReply: vi.fn() }));
vi.mock("@/core/ai/lovable.server", () => ai);
vi.mock("./billing.server", () => ({ billedAiCall: async (_scope: unknown, _operation: unknown, call: () => Promise<unknown>) => call() }));
vi.mock("./stage5-actions.server", async () => {
  const { executePassThrough } = await import("@/core/engine/stage5");
  return { executeStage5: (_db: unknown, _conv: unknown, ...args: Parameters<typeof executePassThrough>) => executePassThrough(...args) };
});

type Row = Record<string, unknown>;
const customer = { id: "customer", workspace_id: "workspace", system: "ecommerce", name: "إسلام", phone: "01000000000", notes: "عميل مسجل", status: 'active' };
const conv = { id: "conversation", workspace_id: "workspace", system: "ecommerce", customer_id: "customer", item_id: null } as unknown as Database["public"]["Tables"]["conversations"]["Row"];
const line = { item_id: "bag", item_name: "حقيبة سوداء", quantity: 1, unit_price: 220, total_price: 220 };
function order(id: string, status: string, created_at: string, extra: Row = {}): Row {
  return { id, status, created_at, workspace_id: "workspace", system: "ecommerce", customer_id: "customer", total: 295, shipping_amount: 75, order_items: [line], is_active: true, ...extra };
}

// In-memory read fixture implements the actual filters/order/limit rather than returning a chosen order.
function database(orders: Row[], customers: Row[] = [customer], bookings: Row[] = []) {
  const queried: string[] = [];
  const tables: Record<string, Row[]> = {
    orders, customers, bookings, merge_info_entries: [], catalog_items: [], engine_events: [],
    messages: [{ id: "old", conversation_id: "conversation", direction: "outbound", body: "طلبك اتسجل برقم DELETED" }],
    system_settings: [{ workspace_id: "workspace", system: "ecommerce", auto_reply_enabled: true }],
  };
  const db = { from(table: string) {
    queried.push(table);
    let rows = [...(tables[table] ?? [])];
    let single = false;
    let max = Infinity;
    let selection = "*";
    const sorting: { column: string; ascending: boolean }[] = [];
    const result = () => {
      const sorted = [...rows].sort((a, b) => {
        for (const { column, ascending } of sorting) {
          const comparison = String(a[column]).localeCompare(String(b[column]));
          if (comparison) return ascending ? comparison : -comparison;
        }
        return 0;
      }).slice(0, max).map((row) => {
        if (table !== "orders" || selection.includes("order_items")) return row;
        const { order_items: _lines, ...rest } = row;
        return rest;
      });
      return { data: single ? sorted[0] ?? null : sorted, error: null };
    };
    const query = {
      select(value: string) { selection = value; return query; },
      eq(column: string, value: unknown) { rows = rows.filter((row) => row[column] === value); return query; },
      in(column: string, values: unknown[]) { rows = rows.filter((row) => values.includes(row[column])); return query; },
      not() { return query; },
      order(column: string, options: { ascending: boolean }) { sorting.push({ column, ascending: options.ascending }); return query; },
      limit(value: number) { max = value; return query; },
      maybeSingle() { single = true; return query; },
      then(resolve: (value: ReturnType<typeof result>) => unknown) { return Promise.resolve(result()).then(resolve); },
    };
    return query;
  } } as unknown as SupabaseClient<Database>;
  return { db, queried };
}

async function run(orders: Row[], customers?: Row[], conversation = conv, bookings: Row[] = []) {
  const fixture = database(orders, customers, bookings);
  const output = await runReplyStages(fixture.db, conversation, { text: "Hi", messageId: "current", key: "test" });
  const stage4 = JSON.parse(String(ai.decideAction.mock.calls[0]?.[1])) as { الملف_الموحد: typeof output.unified };
  expect(stage4.الملف_الموحد).toEqual(output.unified);
  return { records: output.unified.بيانات_طلب_العميل, queried: fixture.queried };
}

beforeEach(() => {
  vi.clearAllMocks();
  ai.understandMessage.mockResolvedValue({ raw: { intent: "تحية" }, usage: {} });
  ai.decideAction.mockResolvedValue({ raw: { situation_summary: "تحية", decisions: ["الرد بالمعلومات"], execution_requirements: { requires_action: false } }, usage: {} });
  ai.draftFinalReply.mockResolvedValue({ text: "أهلاً", usage: {} });
});

describe("additive Stage 2 records passed through Stage 3 to Stage 4", () => {
  it("adds the recorded customer without replacing the existing customer, products, info or Stage 1 fields", async () => {
    const { records } = await run([]);
    const expected = { id: "customer", name: "إسلام", phone: "01000000000", notes: "عميل مسجل", status: 'active' };
    expect(records["بيانات_العميل_المسجلة"]).toEqual(expected);
    expect(records["العميل"]).toEqual(expected);
    expect(records["الطلبات"]).toEqual([]);
    const input = JSON.parse(String(ai.decideAction.mock.calls[0]?.[1])) as { الملف_الموحد: Record<string, unknown> };
    expect(input.الملف_الموحد["الجزء_الأول_بيانات_المنتج"]).toEqual([]);
    expect(input.الملف_الموحد["الجزء_الثاني_بيانات_صفحة_الدمج"]).toEqual([]);
    expect(input.الملف_الموحد["نتائج_المرحلة_الأولى"]).toMatchObject({ "نية العميل": "تحية" });
  });

  it.each(["pending", "confirmed", "shipped"])("fetches the latest %s open order even beyond the existing three-record limit", async (status) => {
    const orders = [
      order("older-open", "pending", "2026-11-20"), order("latest-open", status, "2026-11-21"),
      order("closed-a", "delivered", "2026-11-22"), order("closed-b", "cancelled", "2026-11-23"), order("closed-c", "returned", "2026-11-24"),
    ];
    const { records } = await run(orders);
    expect(records["آخر_طلب_مفتوح"]).toMatchObject({ id: "latest-open", status, total: 295, shipping_amount: 75, order_items: [line] });
    expect(records["الطلبات"]).toEqual(orders.slice(2).reverse().map(({ workspace_id: _w, system: _s, order_items: _l, ...rest }) => rest));
  });

  it.each(["delivered", "cancelled", "returned"])("fetches the latest %s closed order independently of open orders", async (status) => {
    const { records } = await run([
      order("older-closed", "delivered", "2026-11-20"), order("latest-closed", status, "2026-11-21"),
      order("open-a", "pending", "2026-11-22"), order("open-b", "confirmed", "2026-11-23"), order("open-c", "shipped", "2026-11-24"),
    ]);
    expect(records["آخر_طلب_مغلق"]).toMatchObject({ id: "latest-closed", status, order_items: [line] });
    expect(records["آخر_طلب_مفتوح"]).toMatchObject({ id: "open-c", status: "shipped" });
  });

  it("restricts both new order reads to the conversation customer, workspace and system", async () => {
    const { records } = await run([
      order("own-open", "pending", "2026-11-20"), order("own-closed", "delivered", "2026-11-20"),
      ...["pending", "delivered"].flatMap((status) => [
        order("other-customer", status, "2026-11-26", { customer_id: "other" }),
        order("other-workspace", status, "2026-11-26", { workspace_id: "other" }),
        order("other-system", status, "2026-11-26", { system: "services" }),
      ]),
    ]);
    expect(records["آخر_طلب_مفتوح"]).toMatchObject({ id: "own-open" });
    expect(records["آخر_طلب_مغلق"]).toMatchObject({ id: "own-closed" });
  });

  it("passes null for absent orders rather than using an old chat confirmation", async () => {
    const { records } = await run([]);
    expect(records["آخر_طلب_مفتوح"]).toBeNull();
    expect(records["آخر_طلب_مغلق"]).toBeNull();
    expect(records["الطلبات"]).toEqual([]);
  });

  it("passes null for missing customer identity without querying unrelated orders", async () => {
    const { records, queried } = await run([order("unrelated", "pending", "2026-11-26")], [], { ...conv, customer_id: null });
    expect(records["بيانات_العميل_المسجلة"]).toBeNull();
    expect(records["آخر_طلب_مفتوح"]).toBeNull();
    expect(records["آخر_طلب_مغلق"]).toBeNull();
    expect(queried).not.toContain("orders");
    expect(queried).not.toContain("customers");
  });

  it("keeps existing service bookings and does not substitute bookings for orders", async () => {
    const { records, queried } = await run([], [{ ...customer, system: "services" }], { ...conv, system: "services" }, [{ id: "booking", customer_id: "customer", is_active: true }]);
    expect(records["الحجوزات"]).toEqual([{ id: "booking", customer_id: "customer", is_active: true }]);
    expect(records["آخر_طلب_مفتوح"]).toBeNull();
    expect(records["آخر_طلب_مغلق"]).toBeNull();
    expect(queried).not.toContain("orders");
  });
});
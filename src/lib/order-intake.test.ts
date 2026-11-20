import { beforeEach, describe, expect, it, vi } from "vitest";

const extract = vi.fn();
vi.mock("@/core/ai/lovable.server", () => ({ extractOrderDetails: (a: unknown) => extract(a) }));
vi.mock("./billing.server", () => ({ billedAiCall: async (_s: unknown, _o: unknown, fn: () => Promise<unknown>) => fn() }));
const fake: { db: any; tables: Record<string, Row[]>; failInsert: string | null } = { db: null, tables: {}, failInsert: null };
vi.mock("@/integrations/supabase/client.server", () => ({ get supabaseAdmin() { return fake.db; } }));

import { handleOrderIntake, type IntakeCtx } from "./orders.server";

type Row = Record<string, any>;
function database(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = structuredClone(seed);
  let n = 0;
  const from = (name: string) => {
    tables[name] ??= [];
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: Row | undefined;
    const rows = () => tables[name]!.filter((r) => filters.every((f) => f(r)));
    const run = () => {
      if (op === "insert") {
        if (fake.failInsert === name) return { data: null, error: { message: "boom" } };
        const row = { id: payload!["id"] ?? `${name}-${n++}`, ...payload };
        tables[name]!.push(row);
        return { data: [row], error: null };
      }
      if (op === "update") { const hit = rows(); hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null }; }
      if (op === "delete") { const hit = rows(); tables[name] = tables[name]!.filter((r) => !hit.includes(r)); return { data: hit, error: null }; }
      const out = rows().map((r) => name === "orders" ? { ...r, order_items: (tables["order_items"] ?? []).filter((i) => i["order_id"] === r["id"]) } : r);
      return { data: out, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
      insert: (row: Row) => { op = "insert"; payload = row; return q; },
      update: (row: Row) => { op = "update"; payload = row; return q; },
      delete: () => { op = "delete"; return q; },
      maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
      single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error ?? (r.data?.[0] ? null : { message: "none" }) }; },
      then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  return { db: { from }, tables };
}

const item = { id: "item1", workspace_id: "w1", system: "ecommerce", name: "ساعة ذكية", price: 300, currency: "EGP", status: "active" } as any;
const settings = { auto_reply_enabled: true, default_shipping_fee: null } as any;
function setup(convPatch: Row = {}) {
  const conv = { id: "c1", workspace_id: "w1", system: "ecommerce", customer_id: "cust1", is_test: true, order_id: null, order_draft: {}, item_id: "item1", ...convPatch };
  const d = database({
    conversations: [conv], customers: [{ id: "cust1", workspace_id: "w1", name: "FB Name", phone: null, address: null }],
    shipping_rates: [{ workspace_id: "w1", system: "ecommerce", region: "القاهرة", price: 50 }], orders: [], order_items: [], reply_drafts: [], guidance_decisions: [],
  });
  fake.db = d.db; fake.tables = d.tables; fake.failInsert = null;
  return { conv: d.tables["conversations"]![0] as any, tables: d.tables };
}
const ctx = (message: string, intent: string | null = "place_order"): IntakeCtx => ({ eventId: `e-${message}`, nodeId: "direct", evalId: "ev", executionId: null, messageId: null, message, history: [], item, settings, intent, catalogItems: [{ id: "item1", name: item.name }] });
const reply = (tables: Record<string, Row[]>) => tables["reply_drafts"]!.at(-1)!;

describe("conversational order taking", () => {
  beforeEach(() => extract.mockReset());

  it("all five details in one message → order saved first, then confirmation with code and total", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValue({ raw: { action: "order", recipient_name: "منى أحمد", phone: "01112345678", governorate: "القاهرة", shipping_address: "مدينة نصر شارع عباس العقاد 10", quantity: 2 }, usage: null });
    const id = await handleOrderIntake(fake.db, conv, ctx("احجزلي 2 باسم منى أحمد 01112345678 القاهرة مدينة نصر شارع عباس العقاد 10"));
    expect(id).toBeTruthy();
    const order = tables["orders"]![0]!;
    expect(order).toMatchObject({ status: "pending", subtotal: 600, shipping_amount: 50, total: 650, phone: "01112345678", shipping_city: "القاهرة", conversation_id: "c1", is_test: true });
    expect(tables["order_items"]![0]).toMatchObject({ item_id: "item1", quantity: 2, unit_price: 300, total_price: 600 });
    expect(conv.order_id).toBe(order["id"]);
    expect(tables["customers"]![0]).toMatchObject({ name: "منى أحمد", phone: "01112345678", governorate: "القاهرة" });
    const r = reply(tables);
    expect(r["body"]).toContain(`#${order["reference"]}`);
    expect(r["body"]).toContain("650 ج.م");
    expect(r["mode"]).toBe("auto");
  });

  it("details sent step by step → asks only for what is missing, saves on the last one", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValueOnce({ raw: { action: "order", recipient_name: "منى أحمد", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("عايز واحدة، اسمي منى أحمد"));
    expect(reply(tables)["body"]).toContain("رقم التليفون");
    expect(reply(tables)["body"]).not.toContain("ممكن بس الاسم");
    expect(tables["orders"]).toHaveLength(0);

    extract.mockResolvedValueOnce({ raw: { action: "order", phone: "01012345678" }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("01012345678", "other"));
    expect(reply(tables)["body"]).toContain("المحافظة");
    expect(reply(tables)["body"]).not.toContain("ممكن بس رقم التليفون");
    expect(tables["orders"]).toHaveLength(0);

    extract.mockResolvedValueOnce({ raw: { action: "order", governorate: "القاهرة", shipping_address: "مصر الجديدة شارع الحجاز 5" }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("القاهرة مصر الجديدة شارع الحجاز 5", "other"));
    expect(tables["orders"]).toHaveLength(1);
    expect(tables["orders"]![0]).toMatchObject({ recipient_name: "منى أحمد", phone: "01012345678", total: 350 });
    expect(reply(tables)["body"]).toContain("اتسجل بنجاح");
  });

  it("a wrong phone number is asked again and no order is created", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValue({ raw: { action: "order", recipient_name: "منى", phone: "0111", governorate: "القاهرة", shipping_address: "مدينة نصر شارع 10", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("..."));
    expect(tables["orders"]).toHaveLength(0);
    expect(reply(tables)["body"]).toContain("11 رقم");
  });

  it("never confirms when saving the order fails — hands over instead", async () => {
    const { conv, tables } = setup();
    fake.failInsert = "orders";
    extract.mockResolvedValue({ raw: { action: "order", recipient_name: "منى", phone: "01112345678", governorate: "القاهرة", shipping_address: "مدينة نصر شارع 10", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("..."));
    const r = reply(tables);
    expect(r["body"]).toBe("");
    expect(r["mode"]).toBe("human");
    expect(conv.status).toBe("needs_human");
  });

  it("no shipping price for the governorate and no default → staff, not a guessed price", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValue({ raw: { action: "order", recipient_name: "منى", phone: "01112345678", governorate: "أسوان", shipping_address: "شارع النيل 10", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("..."));
    expect(tables["orders"]).toHaveLength(0);
    expect(reply(tables)["mode"]).toBe("human");
  });

  it("cancel after ordering → order marked cancelled and the customer is told", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValueOnce({ raw: { action: "order", recipient_name: "منى", phone: "01112345678", governorate: "القاهرة", shipping_address: "مدينة نصر شارع 10", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("..."));
    extract.mockResolvedValueOnce({ raw: { action: "cancel" }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("لا خلاص الغي الطلب", "cancel_order"));
    expect(tables["orders"]![0]!["status"]).toBe("cancelled");
    expect(reply(tables)["body"]).toContain("إلغاء");
  });

  it("change address after ordering → order updated and new summary sent", async () => {
    const { conv, tables } = setup();
    extract.mockResolvedValueOnce({ raw: { action: "order", recipient_name: "منى", phone: "01112345678", governorate: "القاهرة", shipping_address: "مدينة نصر شارع 10", quantity: 1 }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("..."));
    extract.mockResolvedValueOnce({ raw: { action: "modify", shipping_address: "المعادي شارع 9 عمارة 3" }, usage: null });
    await handleOrderIntake(fake.db, conv, ctx("عايز أغير العنوان للمعادي شارع 9 عمارة 3", "other"));
    expect(tables["orders"]![0]!["shipping_address"]).toBe("المعادي شارع 9 عمارة 3");
    expect(reply(tables)["body"]).toContain("عدّلنا");
  });

  it("services workspaces and unrelated questions are left to the normal reply path", async () => {
    const { conv } = setup({ system: "services" });
    expect(await handleOrderIntake(fake.db, conv, ctx("احجز"))).toBeNull();
    const s2 = setup();
    expect(await handleOrderIntake(fake.db, s2.conv, ctx("بكام؟", "ask_price"))).toBeNull();
    expect(extract).not.toHaveBeenCalled();
  });
});

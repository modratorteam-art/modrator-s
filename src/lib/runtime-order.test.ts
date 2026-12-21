import { beforeEach, describe, expect, it, vi } from "vitest";
const stream = vi.hoisted(() => vi.fn());
vi.mock("ai", () => ({ streamText: stream }));
vi.mock("@/core/ai/lovable.server", () => ({ resolveAi: async () => ({ provider: "openai", model: "test", client: { responses: () => ({}) } }) }));
vi.mock("./billing.server", () => ({ billedAiCall: async (_: unknown, __: unknown, call: () => Promise<unknown>) => call() }));
vi.mock("./pixel.server", () => ({ dispatchPixelEvents: vi.fn() }));
import { runArchitecture } from "./runtime.server";
import { emptyOrder, type OrderState } from "@/core/runtime/order";

type Row = Record<string, any>;
function database() {
  const tables: Record<string, Row[]> = {
    workspaces: [{ id: "w", system: "ecommerce" }],
    architecture_versions: [{ id: "v", workspace_id: "w", status: "active" }], architecture_nodes: [],
    catalog_items: [{ id: "bag", workspace_id: "w", status: "active", name: "شنطة باسوورد", price: null, item_variants: [
      { id: "retail", name: "بالقطعة", price: 220, stock: 10, status: "active" }, { id: "wholesale", name: "جملة", price: 120, stock: 20, status: "active" },
    ] }], shipping_regions: [{ id: "cairo", workspace_id: "w", name: "القاهرة", price: 60 }], runtime_order_drafts: [], orders: [], order_items: [], architecture_action_executions: [],
  };
  const rpc = vi.fn(async (_: string, args: Row) => {
    const rows = tables["runtime_order_drafts"];
    if (!rows) throw new Error("missing drafts");
    const old = rows[0];
    if (old?.["order_id"]) return { data: { draft: old["draft"], revision: old["revision"], order: tables["orders"]?.[0], reused: true }, error: null };
    if ((old?.["revision"] ?? 0) !== args["_revision"]) return { data: null, error: { message: "order draft changed, retry" } };
    const state = args["_draft"] as OrderState;
    const order = args["_complete"] ? { id: "saved", workspace_id: "w", reference: "ABC12345", subtotal: 220, shipping_amount: 60, total: 280 } : null;
    const draft = { workspace_id: "w", conversation_id: "c", draft: state, revision: (old?.["revision"] ?? 0) + 1, order_id: order?.id ?? null };
    tables["runtime_order_drafts"] = [draft];
    if (order) { tables["orders"]?.push(order); tables["order_items"]?.push({ workspace_id: "w", order_id: "saved", item_name: "شنطة باسوورد (بالقطعة)", quantity: state.quantity, unit_price: 220 }); }
    return { data: { draft: state, revision: draft.revision, order, reused: false }, error: null };
  });
  const db = { rpc, from: (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const execute = () => ({ data: (tables[table] ?? []).filter(r => filters.every(f => f(r))), error: null });
    const q: any = { select: () => q, eq: (k: string, value: unknown) => { filters.push(r => r[k] === value); return q; }, in: () => q, limit: () => q, order: () => q,
      insert: async (row: Row) => { tables[table]?.push(row); return { error: null }; },
      single: async () => ({ ...execute(), data: execute().data[0] ?? null }), maybeSingle: async () => ({ ...execute(), data: execute().data[0] ?? null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(execute()).then(resolve) };
    return q;
  } };
  return { db, tables, rpc };
}

beforeEach(() => {
  stream.mockReset();
  stream.mockImplementation(({ instructions, prompt }: { instructions: string; prompt: string }) => {
    const message = prompt.split("رسالة العميل الحالية: ")[1]?.split("\n")[0] ?? "";
    let value: unknown;
    if (instructions.includes('"intent":"product_inquiry|purchase')) value = { intent: message.includes("بتبدأ") ? "product_inquiry" : message.includes("اطلب") ? "purchase" : "other", confidence: 1, product: null };
    else if (instructions.includes("استخرج بيانات طلب الشراء")) {
      const fields: Record<string, unknown> = {
        "محتاج اطلب قطعة": { quantity: 1 }, "أحمد محمد": { name: "أحمد محمد" }, "01012345678": { phone: "01012345678" }, "123": { phone: "123" },
        "القاهرة": { region: "القاهرة" }, "شارع النصر عمارة 12": { address: "شارع النصر عمارة 12" }, "بلاش الطلب": { cancel: true },
      };
      value = fields[message] ?? {};
    } else if (instructions.includes("أنت تطابق كلام العميل مع منتج")) {
      value = { productId: message.includes("اطلب") || message.includes("بتبدأ") ? "bag" : null };
    } else if (instructions.includes("أنت تحدد المتغير المطلوب")) {
      value = { variantId: message.includes("قطعة") || message.includes("اطلب") ? "retail" : null, confidence: "high" };
    } else value = "تمام";
    return { text: Promise.resolve(typeof value === "string" ? value : JSON.stringify(value)), usage: Promise.resolve({ inputTokens: 1, outputTokens: 1 }) };
  });
});

describe("purchase runtime integration", () => {
  it("collects separate messages, saves once, and reads the persisted order on a repeated purchase", async () => {
    const { db, tables, rpc } = database();
    for (const message of ["محتاج اطلب قطعة", "أحمد محمد", "01012345678", "القاهرة"]) {
      const result = await runArchitecture(db, "w", message, "live", { conversationId: "c" });
      expect(result.orderState?.active).toBe(true);
      expect(tables["orders"]).toHaveLength(0);
    }
    const result = await runArchitecture(db, "w", "شارع النصر عمارة 12", "live", { conversationId: "c" });
    expect(result.orderState).toMatchObject({ name: "أحمد محمد", phone: "01012345678", region: "القاهرة", address: "شارع النصر عمارة 12", quantity: 1, variantId: "retail", completed: true });
    expect(tables["orders"]?.[0]).toMatchObject({ reference: "ABC12345", subtotal: 220, shipping_amount: 60, total: 280 });
    expect(tables["order_items"]?.[0]).toMatchObject({ quantity: 1, unit_price: 220 });
    expect(rpc.mock.calls.filter(c => c[1]?.["_complete"])).toHaveLength(1);
    await runArchitecture(db, "w", "محتاج اطلب قطعة", "live", { conversationId: "c" });
    expect(tables["orders"]).toHaveLength(1);
    expect(rpc.mock.calls.filter(c => c[1]?.["_complete"])).toHaveLength(1);
  });
  it("respects product_inquiry while an order draft is active without cancelling the draft", async () => {
    const { db, tables } = database();
    await runArchitecture(db, "w", "محتاج اطلب قطعة", "live", { conversationId: "c" });
    expect(tables["runtime_order_drafts"]?.[0]?.["draft"].active).toBe(true);

    const inquiryResult = await runArchitecture(db, "w", "بتبدأ من كام لحد كام", "live", { conversationId: "c" });

    expect(inquiryResult.intent).toBe("product_inquiry");
    expect(inquiryResult.orderState?.active).toBe(true);
    expect(inquiryResult.outcome).toBe("clarify");
    expect(inquiryResult.trace.some((step) => step.code === "C39")).toBe(true);
    expect(inquiryResult.facts?.every((f) => f.price == null && f.variants.length === 0)).toBe(true);
  });
  it("does not create orders or persist drafts in sandbox", async () => {
    const { db, rpc, tables } = database();
    let state = emptyOrder();
    for (const message of ["محتاج اطلب قطعة", "أحمد محمد", "01012345678", "القاهرة", "شارع النصر عمارة 12"]) {
      const result = await runArchitecture(db, "w", message, "sandbox", { orderState: state });
      if (result.orderState) state = result.orderState;
    }
    expect(state.completed).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
    expect(tables["orders"]).toHaveLength(0);
  });
  it("blocks saving with an invalid phone", async () => {
    const { db, tables } = database();
    for (const message of ["محتاج اطلب قطعة", "أحمد محمد", "123", "القاهرة", "شارع النصر عمارة 12"]) await runArchitecture(db, "w", message, "live", { conversationId: "c" });
    expect(tables["orders"]).toHaveLength(0);
    expect(tables["runtime_order_drafts"]?.[0]?.["draft"].phone).toBeNull();
  });
  it("hands unknown shipping to the team without inventing a fee", async () => {
    const { db, tables } = database(); tables["shipping_regions"] = [];
    const result = await runArchitecture(db, "w", "القاهرة", "sandbox", { orderState: { ...emptyOrder(), active: true, productId: "bag", variantId: "retail", variantName: "بالقطعة", name: "أحمد", phone: "01012345678", address: "شارع النصر عمارة 12", quantity: 1 } });
    expect(result.outcome).toBe("human"); expect(tables["orders"]).toHaveLength(0);
  });
  it("cancels an unfinished draft", async () => {
    const { db, tables } = database();
    await runArchitecture(db, "w", "محتاج اطلب قطعة", "live", { conversationId: "c" });
    const result = await runArchitecture(db, "w", "بلاش الطلب", "live", { conversationId: "c" });
    expect(result.orderState?.active).toBe(false); expect(tables["orders"]).toHaveLength(0);
  });
});

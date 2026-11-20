import { describe, expect, it } from "vitest";
import { collectSources } from "./engine.server";

type Row = Record<string, unknown>;
const scope = { workspace_id: "ws1", system: "services" };
const item = { id: "i1", ...scope, status: "active", name: "خدمة", summary: "ملخص", description: "وصف", price: 250, currency: "EGP", attributes: { duration: "ساعة" } };
function dbFor(tables: Record<string, Row[]>, reads: string[]) {
  return { from: (table: string) => {
    reads.push(table);
    let rows = tables[table] ?? [];
    const q = {
      select: () => q,
      eq: (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q; },
      in: (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; },
      not: (key: string) => { rows = rows.filter((r) => r[key] != null); return q; },
      order: () => q,
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      then: (resolve: (r: unknown) => void) => resolve({ data: rows, error: null }),
    };
    return q;
  } } as never;
}

describe("exclusive reply source collection", () => {
  it("loads item page + customer record only, never manual learning or legacy tables", async () => {
    const reads: string[] = [];
    const learning = { item_id: "i1", ...scope, customer_message: "بكم؟", manual_reply: "السعر 250", review_status: "approved" };
    const db = dbFor({
      item_variants: [{ id: "v1", item_id: "i1", ...scope, name: "باقة", price: 500, attributes: { size: "كبير" } }, { id: "foreign", item_id: "i1", ...scope, workspace_id: "ws2" }],
      learning_cases: [
        { ...learning, id: "approved" },
        { ...learning, id: "edited", review_status: "edited", edited_reply: "السعر 300" },
        { ...learning, id: "pending", review_status: "pending" },
        { ...learning, id: "foreign", system: "ecommerce" },
        { ...learning, id: "nonmanual", manual_reply: null, edited_reply: "نص آلي" },
      ],
      item_knowledge: [{ id: "k1", item_id: "i1", ...scope, kind: "policy", title: "الاسترجاع", body: "خلال 14 يوم" }], customers: [{ id: "c1", ...scope, name: "أحمد" }], bookings: [{ id: "b1", ...scope, customer_id: "c1", status: "confirmed" }], workspace_knowledge: [{ body: "السعر 888" }],
    }, reads);
    const sources = await collectSources(db, { ...scope, customer_id: "c1" } as never, item as never);
    expect(reads.sort()).toEqual(["bookings", "customers", "item_knowledge", "item_variants"]);
    expect(sources.map((s) => s.id)).toEqual(["item:i1", "variant:v1", "item:i1:k1", "customer:c1"]);
    expect(sources[0]?.body).toContain("duration");
    expect(sources.at(-1)?.body).toContain("confirmed");
    expect(sources.some((s) => s.kind === "learning")).toBe(false);
  });
  it("does not use inactive or foreign items", async () => {
    for (const changes of [{ status: "draft" }, { workspace_id: "ws2" }, { system: "ecommerce" }]) {
      const reads: string[] = [];
      expect(await collectSources(dbFor({}, reads), scope as never, { ...item, ...changes } as never)).toEqual([]);
      expect(reads).toEqual([]);
    }
  });
});
import { describe, expect, it } from "vitest";
import { ordersToCsv, parseCsv, planStatusImport, readStatus, type CsvOrder } from "./orders-csv";

const L: Record<string, string> = { pending: "قيد الانتظار", confirmed: "مؤكد", shipped: "تم الشحن", delivered: "تم التسليم", cancelled: "ملغي" };
const order = (p: Partial<CsvOrder>): CsvOrder => ({
  id: "o1", reference: "A100", status: "pending", created_at: "2026-11-20T10:00:00Z", currency: "EGP",
  recipient_name: "منى", phone: "01112345678", shipping_address: "مدينة نصر, شارع 10", shipping_city: "القاهرة",
  subtotal: 300, shipping_amount: 50, total: 350, notes: null, customers: { name: "منى" }, order_items: [{ item_name: "ساعة", quantity: 1 }], ...p,
});
const orders = [
  { id: "o1", reference: "A100", status: "pending" },
  { id: "o2", reference: "A200", status: "confirmed" },
  { id: "o3", reference: "A300", status: "shipped" },
];

describe("orders CSV export", () => {
  it.each([['pending','نشط'],['review','نشط'],['confirmed','نشط'],['deferred','نشط'],['shipped','نشط'],['returned','مغلق'],['delivered','مغلق'],['cancelled','مغلق'],['partially_returned','مغلق'],['partially_delivered','مغلق']])('exports lifecycle for %s without changing status', (status,lifecycle) => {
    const rows = parseCsv(ordersToCsv([order({status})], L));
    expect(rows[1]?.[15]).toBe(lifecycle);
    expect(readStatus(rows[1]?.[2] ?? '',L)).toBe(status);
  });
  it("round-trips: an exported file parses back with the same id, Arabic status and quoted address", () => {
    const rows = parseCsv(ordersToCsv([order({})], L));
    expect(rows).toHaveLength(2);
    expect(rows[1]![0]).toBe("o1");
    expect(rows[1]![2]).toBe("قيد الانتظار");
    expect(rows[1]![7]).toBe("مدينة نصر, شارع 10");
  });
  it("neutralises spreadsheet formulas in customer-written text", () => {
    const rows = parseCsv(ordersToCsv([order({ notes: "=HYPERLINK(\"x\")" })], L));
    expect(rows[1]![14]!.startsWith("'=")).toBe(true);
  });
});

describe("orders CSV status import", () => {
  it("accepts Arabic labels and English keys", () => {
    expect(readStatus(" تم الشحن ", L)).toBe("shipped");
    expect(readStatus("Delivered", L)).toBe("delivered");
    expect(readStatus("في الطريق", L)).toBeNull();
  });
  it("plans only real changes, matched by id or by order number", () => {
    const plan = planStatusImport(parseCsv("معرف الطلب,رقم الطلب,الحالة\no1,A100,تم الشحن\n,A200,مؤكد\n,A300,delivered\n"), orders, L);
    expect(plan.changes).toEqual([
      { id: "o1", reference: "A100", from: "pending", to: "shipped" },
      { id: "o3", reference: "A300", from: "shipped", to: "delivered" },
    ]);
    expect(plan.unchanged).toBe(1);
    expect(plan.errors).toEqual([]);
  });
  it("reports unknown orders and statuses with their line number and skips empty status cells", () => {
    const plan = planStatusImport(parseCsv("معرف الطلب;الحالة\nzzz;مؤكد\no1;في الطريق\no2;\n"), orders, L);
    expect(plan.changes).toEqual([]);
    expect(plan.errors.map((e) => e.line)).toEqual([2, 3]);
  });
  it("rejects a file without a status column", () => {
    const plan = planStatusImport(parseCsv("معرف الطلب,العميل\no1,منى\n"), orders, L);
    expect(plan.errors).toHaveLength(1);
    expect(plan.changes).toEqual([]);
  });
  it("drops an order written twice with different statuses", () => {
    const plan = planStatusImport(parseCsv("معرف الطلب,رقم الطلب,الحالة\no1,A100,مؤكد\no1,A100,ملغي\n"), orders, L);
    expect(plan.changes).toEqual([]);
    expect(plan.errors).toHaveLength(1);
  });
});

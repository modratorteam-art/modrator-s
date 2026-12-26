import { describe, expect, it } from "vitest";
import { orderToText, type CopyOrder } from "./orders-copy";

const order: CopyOrder = {
  id: "order-id", workspace_id: "private-workspace", system: "ecommerce",
  reference: "ORD-123", status: "confirmed", lifecycle: "active", is_active: true,
  created_at: "2026-12-12T10:00:00Z", updated_at: "2026-12-12T11:00:00Z",
  customer_id: "customer-id", conversation_id: null, delivery_zone_id: null,
  recipient_name: "منى", phone: "01012345678", shipping_address: "شارع 10",
  shipping_city: "القاهرة", subtotal: 440, shipping_amount: 50, discount_amount: 10,
  total: 480, currency: "EGP", notes: "الاتصال قبل الوصول\nالدور الثاني",
  status_source: "manual", status_updated_at: null, dafter_status: null,
  dafter_occurred_at: null, last_sync_status: null, last_sync_app: null,
  last_sync_at: null, last_sync_error: null, collected_amount: 0, customers: { name: "منى أحمد" },
  print_count: 0,
  printed_at: null,
  order_items: [{ item_name: "شنطة باسوورد — أسود", quantity: 2, unit_price: 220, total_price: 440, notes: "تغليف هدية" }],
};

describe("simple order copying", () => {
  it("copies only the requested fields in order with plain line breaks", () => {
    expect(orderToText(order, [
      { label: "هاتف بديل", value: "01198765432" },
      { label: "بيانات أخرى", value: "لا تنسخ" },
    ])).toBe([
      "رقم الطلب: ORD-123",
      "اسم العميل: منى",
      "الهاتف: 01012345678",
      "الهاتف البديل: 01198765432",
      "العنوان: شارع 10",
      "المحافظة: القاهرة",
      "", "المنتجات:",
      "شنطة باسوورد — أسود × 2",
      "", "قيمة المنتجات: 440 EGP",
      "الشحن: 50 EGP",
      "الإجمالي شامل الشحن: 480 EGP",
      "", "ملاحظات: الاتصال قبل الوصول الدور الثاني",
    ].join("\n"));
  });
  it("preserves zero prices and distinguishes missing amounts without inventing totals", () => {
    const text = orderToText({ ...order, subtotal: null, total: null, shipping_amount: 0,
      order_items: [{ item_name: "هدية", quantity: 1, unit_price: 0, total_price: 0, notes: null }] });
    expect(text).toContain("قيمة المنتجات: —");
    expect(text).toContain("الشحن: 0 EGP");
    expect(text).toContain("الإجمالي شامل الشحن: —");
    expect(text).not.toContain("480 EGP");
    expect(text).not.toContain("null");
    expect(text).not.toContain("undefined");
  });
  it("uses the customer's saved alternate phone and recipient name as fallback", () => {
    const text = orderToText({ ...order, customers: { name: "", alternate_phone: "01112345678" } });
    expect(text).toContain("اسم العميل: منى\n");
    expect(orderToText({ ...order, recipient_name: null })).toContain("اسم العميل: منى أحمد\n");
    expect(orderToText({ ...order, recipient_name: "   " })).toContain("اسم العميل: منى أحمد\n");
    expect(text).toContain("الهاتف البديل: 01112345678\n");
    expect(orderToText({ ...order, customers: null })).toContain("الهاتف البديل: —\n");
  });
  it("prefers the order-specific alternate phone over the customer profile", () => {
    expect(orderToText({ ...order, customers: { name: "منى", alternate_phone: "01111111111" } },
      [{ label: "الهاتف البديل", value: "01222222222" }])).toContain("الهاتف البديل: 01222222222\n");
  });
  it("keeps multiple products separate and normalizes pasted whitespace and direction overrides", () => {
    const text = orderToText({ ...order, shipping_address: "شارع\r\n10\t القاهرة",
      order_items: [...order.order_items, { item_name: "\u202eشنطة\nبيضاء\u202c", quantity: 1,
        unit_price: null, total_price: null, notes: null }] });
    expect(text).toContain("العنوان: شارع 10 القاهرة\n");
    expect(text).toContain("شنطة باسوورد — أسود × 2\nشنطة بيضاء × 1\n");
    expect(text).not.toMatch(/[\u202a-\u202e\u2066-\u2069\r\t]/);
  });
});

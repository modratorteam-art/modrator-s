import { describe, expect, it } from "vitest";
import {
  DafterPayloadValidationError,
  mapDafterStatus,
  parseDafterInboundWebhookPayload,
  toDafterOutboundOrderPayload,
} from "./mapper";
import type { DafterOrderSource } from "./types";

const order: DafterOrderSource = {
  id: "order-uuid-1",
  reference: "MDR-1001",
  total: "145.50",
  subtotal: "125.50",
  shipping_amount: "20.00",
  recipient_name: "سارة",
  phone: "01000000000",
  shipping_address: "شارع التحرير",
  shipping_city: "القاهرة",
  customers: {
    name: "سارة أحمد",
    phone: "01000000000",
    alternate_phone: "01100000000",
    governorate: "القاهرة",
    city: "مدينة نصر",
    address: "شارع التحرير، مبنى 5",
    landmark: "بجوار محطة المترو",
  },
  order_items: [
    {
      id: "line-1",
      item_id: "item-1",
      variant_id: "variant-1",
      quantity: 2,
      unit_price: "50.25",
      unit_cost: "30",
    },
    {
      id: "line-2",
      item_id: "item-2",
      variant_id: null,
      quantity: 1,
      unit_price: 25,
      unit_cost: null,
    },
  ],
};

const merchant = {
  workspace_id: "workspace-1",
  store_name: "متجر الاختبار من بيانات المستودع",
  contact_phone: "0220000000",
};

describe("Dafter mapper", () => {
  it("maps a persisted Modrator order to the outbound payload and calculates item totals", () => {
    const payload = toDafterOutboundOrderPayload(order, "order.created", merchant);
    expect(payload.modrator_order_id).toBe(order.id);
    expect(payload.customer).toMatchObject({
      name: "سارة أحمد",
      governorate: "القاهرة",
      city: "مدينة نصر",
    });
    expect(payload.merchant).toMatchObject({
      ...merchant,
      merchant_id: merchant.workspace_id,
      name: merchant.store_name,
      phone: merchant.contact_phone,
    });
    expect(payload.financials).toEqual({
      items_subtotal: 125.5,
      shipping_fee: 20,
      total_cod_amount: 145.5,
    });
    expect(payload.items[0]).toMatchObject({
      item_id: "item-1",
      variant_id: "variant-1",
      quantity: 2,
      sale_price: 50.25,
      cost_price: 30,
    });
    expect(payload.items[1]).not.toHaveProperty("variant_id");
    expect(payload.items[1]?.cost_price).toBeUndefined();
  });

  it("maps only the five approved Dafter status pairs", () => {
    expect(mapDafterStatus("in_delivery", "assigned")).toEqual({
      status: "shipped",
      dafter_status: "assigned",
    });
    expect(mapDafterStatus("delivered", "delivered")).toEqual({
      status: "delivered",
      dafter_status: "delivered",
    });
    expect(mapDafterStatus("partially_delivered", "returned_partial")).toEqual({
      status: "partially_delivered",
      dafter_status: "returned_partial",
    });
    expect(mapDafterStatus("returned", "returned_full")).toEqual({
      status: "returned",
      dafter_status: "returned_full",
    });
    expect(mapDafterStatus("cancelled", "cancelled")).toEqual({
      status: "cancelled",
      dafter_status: "cancelled",
    });
    expect(mapDafterStatus("in_delivery", "delivered")).toBeNull();
    expect(mapDafterStatus("pending", "pending")).toBeNull();
  });

  const inbound = {
    event_type: "order.status_changed",
    modrator_order_id: "MDR-1001",
    status: "delivered",
    dafter_status: "delivered",
    shipping_fee: 0,
    items: [{ modrator_product_id: "p-1", name: "منتج" }],
    collected_amount: 145.5,
    occurred_at: "2026-12-06T16:00:00.000Z",
  };

  it("validates the inbound webhook contract and accepts nullable optional fields", () => {
    expect(parseDafterInboundWebhookPayload({ ...inbound, collected_amount: null, occurred_at: null,
      installation_id: null, event_id: null, idempotency_key: null, extra: null }).collected_amount).toBeNull();
    expect(parseDafterInboundWebhookPayload({ ...inbound, occurred_at: null }).occurred_at).toMatch(/^\d{4}-/);
  });

  it.each([
    ["missing or unsupported status", { status: undefined }, ["status", "dafter_status"]],
    ["missing shipping fee", { shipping_fee: undefined }, ["shipping_fee"]],
    ["null shipping fee", { shipping_fee: null }, ["shipping_fee"]],
    ["confirmed null shipping fee", { shipping_fee: null, shipping_cost_confirmed: true }, ["shipping_fee"]],
    ["negative shipping fee", { shipping_fee: -1 }, ["shipping_fee"]],
    ["missing order id", { modrator_order_id: " " }, ["modrator_order_id"]],
    ["missing product id", { items: [{ name: "منتج" }] }, ["items[0].modrator_product_id"]],
    ["missing product name", { items: [{ modrator_product_id: "p-1" }] }, ["items[0].name"]],
  ])("rejects inbound webhook with %s", (_name, change, fields) => {
    try {
      parseDafterInboundWebhookPayload({ ...inbound, ...change });
      throw new Error("expected payload validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DafterPayloadValidationError);
      expect((error as DafterPayloadValidationError).missingFields).toEqual(fields);
    }
  });

  it.each([
    ["explicit null", { shipping_fee: null }],
    ["omitted", { shipping_fee: undefined }],
  ])("accepts %s shipping fee only when confirmed as not charged", (_name, fee) => {
    const parsed = parseDafterInboundWebhookPayload({ ...inbound, ...fee, shipping_cost_confirmed: false });
    expect(parsed.shipping_fee).toBeNull();
    expect(parsed.shipping_cost_confirmed).toBe(false);
  });

  it("rejects a non-boolean shipping cost confirmation", () => {
    expect(() => parseDafterInboundWebhookPayload({ ...inbound, shipping_cost_confirmed: "false" }))
      .toThrowError(expect.objectContaining({ missingFields: ["shipping_cost_confirmed"] }));
  });

  it("accepts Golden Payload ب with a confirmed shipping fee", () => {
    const parsed = parseDafterInboundWebhookPayload({ ...inbound, shipping_fee: 50, shipping_cost_confirmed: true });
    expect(parsed.shipping_fee).toBe(50);
    expect(parsed.shipping_cost_confirmed).toBe(true);
  });

  it("rejects orders with no persisted order items instead of inventing item data", () => {
    expect(() =>
      toDafterOutboundOrderPayload({ ...order, order_items: [] }, "order.created", merchant),
    ).toThrow(/بلا أصناف/);
  });

  it("allows outbound order with only identity, product id and total when optional values are absent", () => {
    const sparse = { ...order, shipping_amount: null, subtotal: null, recipient_name: null, phone: null,
      shipping_city: null, shipping_address: null,
      order_items: [{ ...order.order_items[0]!, unit_price: null, unit_cost: null }] };
    const payload = toDafterOutboundOrderPayload(sparse, "order.created", merchant);
    expect(payload.financials).toEqual({ total_cod_amount: 145.5 });
    expect(payload.financials).not.toHaveProperty("shipping_fee");
    expect(payload.financials).not.toHaveProperty("items_subtotal");
    expect(JSON.stringify(payload)).not.toContain(":null");
  });

  it.each([
    ["order id", { id: " " }],
    ["product id", { order_items: [{ ...order.order_items[0]!, item_id: " " }] }],
    ["total", { total: null }],
  ])("rejects outbound payload without %s", (_name, change) => {
    expect(() => toDafterOutboundOrderPayload({ ...order, ...change }, "order.created", merchant)).toThrow();
  });

  it("sends the mapped Dafter zone UUID, never the local shipping-region UUID", () => {
    const externalId = "a82741d4-f65c-48c2-a89c-5e927f6a73c0";
    const mapped = toDafterOutboundOrderPayload(
      {
        ...order,
        delivery_zone_id: "local-region-uuid",
        shipping_regions: { dafter_delivery_zone_id: externalId },
      },
      "order.created",
      merchant,
    );
    expect(mapped.delivery_zone_id).toBe(externalId);
    expect(mapped.delivery_zone_id).not.toBe("local-region-uuid");
  });

  it("sends null for an unmapped local region without leaking its UUID", () => {
    const payload = toDafterOutboundOrderPayload(
      { ...order, delivery_zone_id: "local-region-uuid", shipping_regions: null },
      "order.created", merchant,
    );
    expect(payload.delivery_zone_id).toBeUndefined();
  });
  it("sends null when no delivery zone is saved", () => {
    expect(toDafterOutboundOrderPayload(order, "order.created", merchant).delivery_zone_id).toBeUndefined();
  });
});

describe("Dafter receiver contract", () => {
  it("never sends explicit nulls and always sends unit_price with a product identity", () => {
    const payload = toDafterOutboundOrderPayload(order, "order.created", merchant);
    const json = JSON.stringify(payload);
    expect(json).not.toContain("null");
    expect(payload.items[0]).toMatchObject({ unit_price: 50.25, modrator_product_id: "item-1", modrator_variant_id: "variant-1" });
    expect(payload).not.toHaveProperty("delivery_zone_id");
    expect(payload.items[1]).not.toHaveProperty("cost_price");
  });

  it("sends the saved line name so Dafter can create an unknown product", () => {
    const named = { ...order, order_items: order.order_items.map((line) => ({ ...line, item_name: "شنطة" })) };
    const payload = toDafterOutboundOrderPayload(named, "order.created", merchant);
    expect(payload.items.map((item) => item.name)).toEqual(["شنطة", "شنطة"]);
  });
});

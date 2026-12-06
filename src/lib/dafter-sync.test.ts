import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildDafterOrderPayload,
  calculateDafterCod,
  verifyDafterSignature,
} from "./dafter-sync.server";

const order = {
  id: "d66200ed-5625-4e75-bbf2-39ef4cab7554",
  created_at: "2026-12-06T04:20:00.000Z",
  delivery_zone_id: "1f773333-5a6d-46fc-b13f-2422c5fa1e01",
  subtotal: 900,
  shipping_amount: 60,
  status: "pending",
  notes: "الاتصال قبل الوصول",
  recipient_name: "أحمد محمود سالم",
  phone: "01012345678",
  shipping_address: "شارع عباس العقاد",
  shipping_city: "مدينة نصر",
  customers: {
    name: "أحمد محمود سالم",
    phone: "01012345678",
    alternate_phone: "01187654321",
    governorate: "القاهرة",
    city: "مدينة نصر",
    address: "شارع عباس العقاد",
    landmark: "بجوار المتجر",
  },
  order_items: [
    {
      item_id: "3d7f844e-8ab0-4f3b-83a4-989fb5934b50",
      variant_id: "6f6d0f97-7c2c-44d9-a6fb-c58e1b1d82a4",
      item_name: "قميص كاجوال كلاسيك",
      quantity: 2,
      unit_price: 450,
      unit_cost: 280,
      total_price: 900,
      notes: "أزرق - مقاس L",
    },
  ],
};

const merchant = {
  id: "d66200ed-5625-4e75-bbf2-39ef4cab7555",
  owner_id: "d66200ed-5625-4e75-bbf2-39ef4cab7556",
  dafter_merchant_id: "merchant-01",
  dafter_merchant_name: "متجر الأناقة",
  dafter_merchant_phone: "01234567890",
};

describe("Dafter integration payload", () => {
  it("keeps the contract COD equation as items subtotal plus shipping fee", () => {
    expect(calculateDafterCod(900, 60)).toBe(960);
  });

  it("maps stable Modrator IDs, customer, merchant, costs, and item notes", () => {
    const payload = buildDafterOrderPayload({
      event: "order.created",
      occurredAt: "2026-12-06T04:20:00.000Z",
      order,
      merchant,
    });

    expect(payload.modrator_order_id).toBe(order.id);
    expect(payload.delivery_zone_id).toBe(order.delivery_zone_id);
    expect(payload.customer).toMatchObject({
      alternate_phone: "01187654321",
      governorate: "القاهرة",
      landmark: "بجوار المتجر",
    });
    expect(payload.merchant).toEqual({
      merchant_id: "merchant-01",
      name: "متجر الأناقة",
      phone: "01234567890",
    });
    expect(payload.items[0]).toMatchObject({
      modrator_product_id: order.order_items[0]!.item_id,
      modrator_variant_id: order.order_items[0]!.variant_id,
      cost_price: 280,
      total_price: 900,
      notes: "أزرق - مقاس L",
    });
    expect(payload.financials).toEqual({
      items_subtotal: 900,
      shipping_fee: 60,
      total_cod_amount: 960,
    });
  });
});

describe("Dafter webhook signature", () => {
  it("verifies the exact raw JSON body using the sha256 header format", () => {
    const raw = '{"event_type":"order.status_changed","modrator_order_id":"order-id"}';
    const secret = "test-shared-secret";
    const hex = createHmac("sha256", secret).update(raw, "utf8").digest("hex");

    expect(verifyDafterSignature(raw, `sha256=${hex}`, secret)).toBe(true);
    expect(verifyDafterSignature(`${raw} `, `sha256=${hex}`, secret)).toBe(false);
    expect(verifyDafterSignature(raw, `sha256=${hex}`, "wrong-secret")).toBe(false);
    expect(verifyDafterSignature(raw, `sha256=${"a".repeat(64)}`, secret)).toBe(false);
  });
});

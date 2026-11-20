import { describe, expect, it } from "vitest";
import { buildPixelEvent, normalizePhone, PIXEL_EVENT_NAME, sha256, type PixelOrder } from "./events";

const order: PixelOrder = {
  id: "o1", reference: "A100", total: 350, currency: "EGP", recipient_name: "منى أحمد", phone: "01112345678",
  shipping_city: "القاهرة", customer_id: "cust1", items: [{ item_id: "item1", quantity: 2 }],
};
const now = new Date("2026-11-20T12:00:00Z");

describe("pixel event names", () => {
  it("a new order is Purchase; delivered and returned are extra events", () => {
    expect(PIXEL_EVENT_NAME.placed).toBe("Purchase");
    expect(PIXEL_EVENT_NAME.delivered).toBe("OrderDelivered");
    expect(PIXEL_EVENT_NAME.returned).toBe("OrderReturned");
  });
});

describe("Egyptian phone normalisation", () => {
  it("adds the country code and accepts Arabic digits", () => {
    expect(normalizePhone("01112345678")).toBe("201112345678");
    expect(normalizePhone("٠١١١٢٣٤٥٦٧٨")).toBe("201112345678");
    expect(normalizePhone("+20 111 234 5678")).toBe("201112345678");
    expect(normalizePhone("123")).toBeNull();
  });
});

describe("buildPixelEvent", () => {
  it("placed order → Purchase with order value, hashed phone and a stable event id", async () => {
    const e = (await buildPixelEvent(order, { kind: "placed", eventId: "o1:placed", occurredAt: "2026-11-20T11:00:00Z", channel: "whatsapp" }, now))!;
    expect(e["event_name"]).toBe("Purchase");
    expect(e["event_id"]).toBe("o1:placed");
    expect(e["action_source"]).toBe("chat");
    expect((e["custom_data"] as any).value).toBe(350);
    expect((e["user_data"] as any).ph).toEqual([await sha256("201112345678")]);
    expect(JSON.stringify(e)).not.toContain("01112345678"); // never sent in plain text
  });
  it("Messenger orders are business-messaging events with the page-scoped id", async () => {
    const e = (await buildPixelEvent(order, { kind: "delivered", eventId: "o1:delivered", occurredAt: "2026-11-20T11:00:00Z", channel: "messenger", pageId: "p1", psid: "u1" }, now))!;
    expect(e["action_source"]).toBe("business_messaging");
    expect(e["messaging_channel"]).toBe("messenger");
    expect((e["user_data"] as any).page_scoped_user_id).toBe("u1");
  });
  it("events older than 7 days are not sent", async () => {
    expect(await buildPixelEvent(order, { kind: "returned", eventId: "o1:returned", occurredAt: "2026-11-10T11:00:00Z", channel: "whatsapp" }, now)).toBeNull();
  });
});

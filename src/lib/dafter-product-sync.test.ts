import { describe, expect, it } from "vitest";
import {
  buildDafterProductPayload,
  resolveProductCoverImageUrl,
  type DafterProductOutboxEvent,
} from "./dafter-product-sync.server";

const itemId = "11111111-1111-4111-8111-111111111111";
const workspaceId = "22222222-2222-4222-8222-222222222222";

function event(overrides: Partial<DafterProductOutboxEvent> = {}): DafterProductOutboxEvent {
  return {
    id: "event-1",
    workspace_id: workspaceId,
    item_id: itemId,
    event_type: "product.created",
    payload: {
      modrator_product_id: itemId,
      name: "منتج اختبار",
      cover_image: `${workspaceId}/catalog/image.jpg`,
      purchase_price: 120.5,
      occurred_at: "2026-12-29T20:00:00.000Z",
    },
    installation_id: "33333333-3333-4333-8333-333333333333",
    idempotency_key: "modrator:product-event:event-1",
    attempts: 1,
    ...overrides,
  };
}

describe("Dafter product sync", () => {
  it("keeps an external image URL unchanged", () => {
    expect(
      resolveProductCoverImageUrl(
        itemId,
        "https://cdn.example/product.jpg",
        "https://modrator.example",
      ),
    ).toBe("https://cdn.example/product.jpg");
  });

  it("turns an owned catalog path into a stable public route", () => {
    expect(
      resolveProductCoverImageUrl(
        itemId,
        `${workspaceId}/catalog/image.jpg`,
        "https://modrator.example",
      ),
    ).toBe(`https://modrator.example/api/public/catalog-image/${itemId}`);
  });

  it("rejects a relative cover image when no public origin is configured", () => {
    expect(() => buildDafterProductPayload(event(), event().installation_id!, null)).toThrow(
      "تعذر تكوين رابط عام لصورة المنتج؛ تحقق من ضبط MODRATOR_PUBLIC_BASE_URL أو public_base_url",
    );
  });

  it("omits unavailable images and null purchase prices", () => {
    const payload = buildDafterProductPayload(
      event({ payload: { ...event().payload, cover_image: null, purchase_price: null } }),
      event().installation_id!,
      "https://modrator.example",
    );
    expect(payload).not.toHaveProperty("image_url");
    expect(payload).not.toHaveProperty("purchase_price");
  });

  it("maps purchase_price from cost_price and supports partial updates", () => {
    const payload = buildDafterProductPayload(
      event({ event_type: "product.updated", payload: { ...event().payload, name: null } }),
      event().installation_id!,
      "https://modrator.example",
    );
    expect(payload.event).toBe("product.updated");
    expect(payload).not.toHaveProperty("name");
    expect(payload.purchase_price).toBe(120.5);
  });

  it("requires a name for product.created", () => {
    expect(() =>
      buildDafterProductPayload(
        event({ payload: { ...event().payload, name: null } }),
        event().installation_id!,
        null,
      ),
    ).toThrow(/اسم المنتج/);
  });
});

import { describe, expect, it } from "vitest";
import type { GuidanceCard } from "./types";
import { defaultProductId } from "./runtime";
import { decidePricing, parseMatch, type CatalogProduct } from "@/core/runtime/catalog";
import { verifyClaims } from "@/core/runtime/claims";

const defaultCard: GuidanceCard = {
  id: "default-card",
  workspace_id: "workspace-1",
  prompt_id: null,
  title: "المنتج الافتراضي",
  card_type: "behavior_rule",
  scope: "product",
  activation: { intents: [], keywords: [], product_id: null, scopes: ["product"] },
  content: "عند طلب الشراء العام، استخدم هذا المنتج الافتراضي",
  active: true,
  priority: 50,
  product_id: "catalog-bag",
  section: null,
  source_reference: null,
  target_capability: "C15.default_product",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const catalog: CatalogProduct[] = [
  { id: "catalog-bag", name: "شنطة باسوورد", price: 275, variants: [] },
];

describe("guidance → C15 integration", () => {
  it("resolves a generic purchase to the configured catalog item and guards its real price", () => {
    const productId = defaultProductId([defaultCard], { intent: "purchase", message: "عايز أطلب" });
    const matched = parseMatch({ productId }, catalog);
    expect(matched.product?.name).toBe("شنطة باسوورد");

    const pricing = decidePricing(matched.product!, matched.variant);
    expect(pricing).toMatchObject({ path: "C03", price: 275 });
    if (pricing.path !== "C03") throw new Error("expected direct catalog pricing");
    expect(
      verifyClaims("سعر شنطة باسوورد 275 ج.م", {
        prices: [pricing.price],
        numbers: [],
        phones: [],
        deliveryPromise: null,
      }).ok,
    ).toBe(true);
    expect(
      verifyClaims("سعر شنطة باسوورد 300 ج.م", {
        prices: [pricing.price],
        numbers: [],
        phones: [],
        deliveryPromise: null,
      }).ok,
    ).toBe(false);
  });

  it("does not fabricate a default item when the configured id is absent from the live catalog", () => {
    const productId = defaultProductId([defaultCard], { intent: "purchase", message: "عايز أطلب" });
    expect(parseMatch({ productId }, []).product).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { verifyClaims } from "./claims";
import { decidePricing, parseMatch, pricedFacts, type CatalogProduct } from "./catalog";

const bag: CatalogProduct = { id: "b1", name: "شنطة باسوورد", price: null, variants: [
  { name: "قطاعي", price: 150, stock: 3 }, { name: "جملة", price: 120, stock: 10 }] };
const direct: CatalogProduct = { id: "d1", name: "محفظة", price: 90, variants: [] };
const none: CatalogProduct = { id: "n1", name: "كروس", price: null, variants: [{ name: "عادي", price: null, stock: null }] };
const items = [bag, direct, none];

describe("pricing tree", () => {
  it("general question on a multi-variant product asks which variant", () => {
    const m = parseMatch({ productId: "b1", variant: null }, items);
    expect(decidePricing(m.product!, m.variant)).toEqual({ path: "C08", options: ["قطاعي", "جملة"] });
  });
  it("named variant answers with its price and passes claim checks", () => {
    const m = parseMatch({ productId: "b1", variant: "جمله" }, items);
    const d = decidePricing(m.product!, m.variant);
    expect(d).toMatchObject({ path: "C09", price: 120 });
    const f = pricedFacts(bag, d);
    const v = verifyClaims("سعر الجملة 120 ج.م", { prices: f.variants.map((x) => x.price as number), numbers: [], phones: [], deliveryPromise: null });
    expect(v.ok).toBe(true);
    expect(verifyClaims("قطاعي 150 ج.م", { prices: [120], numbers: [], phones: [], deliveryPromise: null }).ok).toBe(false);
  });
  it("chosen variant price wins over the product base price and reaches product-level facts", () => {
    const both: CatalogProduct = { id: "x", name: "شنطة", price: 200, variants: [{ name: "جملة", price: 120, stock: 5 }] };
    const d = decidePricing(both, both.variants[0]!);
    expect(d).toMatchObject({ path: "C09", price: 120 });
    expect(pricedFacts(both, d).price).toBe(120);
  });
  it("direct price answers directly", () => {
    expect(decidePricing(direct, null)).toEqual({ path: "C03", price: 90, variant: null });
  });
  it("no price anywhere hands to a human", () => {
    expect(decidePricing(none, null)).toEqual({ path: "K11" });
  });
  it("ignores ids outside the catalog", () => {
    expect(parseMatch({ productId: "fake" }, items).product).toBeNull();
  });
});

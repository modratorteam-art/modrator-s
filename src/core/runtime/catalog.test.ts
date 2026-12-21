import { describe, expect, it } from "vitest";
import { verifyClaims } from "./claims";
import {
  catalogForMatching,
  C15_INSTRUCTIONS,
  C37_INSTRUCTIONS,
  decidePricing,
  parseProductMatch,
  parseVariantMatch,
  pricedFacts,
  type CatalogProduct,
} from "./catalog";

const hairbrush: CatalogProduct = {
  id: "hb1",
  name: "هيربراش",
  price: 399,
  variants: [{ id: "qty2", name: "عدد 2", price: 749, stock: 10 }],
};
const bag: CatalogProduct = {
  id: "b1",
  name: "شنطة باسوورد",
  price: null,
  variants: [
    { id: "retail", name: "بالقطعة", price: 220, stock: 10 },
    { id: "wholesale", name: "جملة", price: 120, stock: 20 },
  ],
};
const direct: CatalogProduct = { id: "d1", name: "محفظة", price: 90, variants: [] };
const none: CatalogProduct = {
  id: "n1",
  name: "كروس",
  price: null,
  variants: [{ id: "plain", name: "عادي", price: null, stock: null }],
};
const items = [hairbrush, bag, direct, none];

describe("catalog matching and pricing tree", () => {
  it("keeps C15 limited to base product ids and names", () => {
    expect(catalogForMatching(items)).toEqual(items.map(({ id, name }) => ({ id, name })));
    expect(C15_INSTRUCTIONS).not.toContain("variant");
    expect(C37_INSTRUCTIONS).toContain("variantId");
  });

  it("validates a base product match and rejects unknown product ids", () => {
    expect(parseProductMatch({ productId: "hb1" }, items)).toBe(hairbrush);
    expect(parseProductMatch({ productId: "fake" }, items)).toBeNull();
  });

  it("a product without variants stays on the base price path", () => {
    const product = parseProductMatch({ productId: "d1" }, items)!;
    expect(product.variants).toHaveLength(0);
    expect(decidePricing(product, null)).toEqual({ path: "C03", price: 90, variant: null });
  });

  it("general price inquiry on a product with a variant but a base price uses C03", () => {
    const product = parseProductMatch({ productId: "hb1" }, items)!;
    const d = decidePricing(product, null);
    expect(d).toEqual({ path: "C03", price: 399, variant: null });
    expect(pricedFacts(product, d)).toMatchObject({ name: "هيربراش", price: 399, variants: [] });
  });

  it("matches an explicitly named variant in a multi-variant product", () => {
    expect(parseVariantMatch({ variantId: "wholesale", confidence: "high" }, bag.variants)).toBe(bag.variants[1]);
    expect(parseVariantMatch({ variantId: "جملة", confidence: "high" }, bag.variants)).toBe(bag.variants[1]);
    expect(decidePricing(bag, parseVariantMatch({ variantId: "جملة" }, bag.variants))).toMatchObject({ path: "C09", price: 120 });
  });

  it("matches a per-piece option when it is explicitly requested", () => {
    expect(parseVariantMatch({ variantId: "بالقطعة", confidence: "high" }, bag.variants)).toBe(bag.variants[0]);
    expect(decidePricing(bag, parseVariantMatch({ variantId: "retail" }, bag.variants))).toMatchObject({ path: "C09", price: 220 });
  });

  it("uses the base price for a one-piece question on a multi-pack product", () => {
    const selected = parseVariantMatch({ variantId: null, confidence: "none" }, hairbrush.variants);
    expect(selected).toBeNull();
    expect(decidePricing(hairbrush, selected)).toEqual({ path: "C03", price: 399, variant: null });
  });

  it("rejects fake or non-member variant ids and names", () => {
    expect(parseVariantMatch({ variantId: "not-a-variant" }, bag.variants)).toBeNull();
    expect(parseVariantMatch({ variant: "مقاس غير مسجل" }, bag.variants)).toBeNull();
    expect(parseVariantMatch({ variantId: "retail" }, hairbrush.variants)).toBeNull();
  });

  it("asks which variant for a no-base-price product with multiple choices", () => {
    expect(decidePricing(bag, null)).toEqual({ path: "C08", options: ["بالقطعة", "جملة"] });
  });

  it("named variant facts pass claim checks without exposing other variant prices", () => {
    const d = decidePricing(bag, parseVariantMatch({ variantId: "wholesale" }, bag.variants));
    const f = pricedFacts(bag, d);
    const v = verifyClaims("سعر الجملة 120 ج.م", {
      prices: f.variants.map((x) => x.price as number),
      numbers: [],
      phones: [],
      deliveryPromise: null,
    });
    expect(v.ok).toBe(true);
    expect(verifyClaims("بالقطعة 220 ج.م", {
      prices: [120], numbers: [], phones: [], deliveryPromise: null,
    }).ok).toBe(false);
  });

  it("hands over if no price exists", () => {
    expect(decidePricing(none, null)).toEqual({ path: "K11" });
  });

  it("preserves product description in pricedFacts for C03, C09, and fallback", () => {
    const product: CatalogProduct = {
      id: "p1",
      name: "هيربراش",
      price: 399,
      description: "قدرة 1200 وات",
      variants: [{ id: "v1", name: "عدد 2", price: 749, stock: 5 }],
    };

    const c03 = pricedFacts(product, { path: "C03", price: 399, variant: null });
    expect(c03.description).toBe("قدرة 1200 وات");

    const c09 = pricedFacts(product, { path: "C09", price: 749, variant: product.variants[0]! });
    expect(c09.description).toBe("قدرة 1200 وات");

    const fallback = pricedFacts(product, { path: "K11" });
    expect(fallback.description).toBe("قدرة 1200 وات");
  });
});

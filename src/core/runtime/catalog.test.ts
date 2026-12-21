import { describe, expect, it } from "vitest";
import { verifyClaims } from "./claims";
import {
  decidePricing,
  isSingleUnitInquiry,
  parseMatch,
  pricedFacts,
  type CatalogProduct,
} from "./catalog";

const hairbrush: CatalogProduct = {
  id: "hb1",
  name: "هيربراش",
  price: 399,
  variants: [{ name: "عدد 2", price: 749, stock: 10 }],
};

const bag: CatalogProduct = {
  id: "b1",
  name: "شنطة باسوورد",
  price: null,
  variants: [
    { name: "قطاعي", price: 150, stock: 3 },
    { name: "جملة", price: 120, stock: 10 },
  ],
};

const direct: CatalogProduct = { id: "d1", name: "محفظة", price: 90, variants: [] };
const none: CatalogProduct = {
  id: "n1",
  name: "كروس",
  price: null,
  variants: [{ name: "عادي", price: null, stock: null }],
};

const items = [hairbrush, bag, direct, none];

describe("pricing tree & single unit protection", () => {
  it("general price inquiry on product with base price and variant returns base price C03", () => {
    const m = parseMatch({ productId: "hb1", variant: null }, items);
    const d = decidePricing(m.product!, m.variant);
    expect(d).toEqual({ path: "C03", price: 399, variant: null });
    const f = pricedFacts(hairbrush, d);
    expect(f.price).toBe(399);
    expect(f.name).toBe("هيربراش");
    expect(f.variants).toHaveLength(0);
  });

  it("explicit variant inquiry returns variant price C09", () => {
    const m = parseMatch({ productId: "hb1", variant: "عدد 2" }, items);
    const d = decidePricing(m.product!, m.variant);
    expect(d).toMatchObject({ path: "C09", price: 749 });
    const f = pricedFacts(hairbrush, d);
    expect(f.price).toBe(749);
    expect(f.name).toBe("هيربراش (عدد 2)");
  });

  it("isSingleUnitInquiry correctly detects unit inquiry keywords and ignores general text", () => {
    expect(isSingleUnitInquiry("الواحده بكام")).toBe(true);
    expect(isSingleUnitInquiry("الواحدة بكام لو سمحت")).toBe(true);
    expect(isSingleUnitInquiry("سعر القطعة كام")).toBe(true);
    expect(isSingleUnitInquiry("عايز حبة واحدة")).toBe(true);
    expect(isSingleUnitInquiry("مفرد بكام")).toBe(true);
    expect(isSingleUnitInquiry("بكام")).toBe(false);
    expect(isSingleUnitInquiry("عرض القطعتين بكام")).toBe(false);
    expect(isSingleUnitInquiry("جملة")).toBe(false);
  });

  it("general question on a multi-variant product without base price asks which variant (C08)", () => {
    const m = parseMatch({ productId: "b1", variant: null }, items);
    expect(decidePricing(m.product!, m.variant)).toEqual({
      path: "C08",
      options: ["قطاعي", "جملة"],
    });
  });

  it("named variant answers with its price and passes claim checks", () => {
    const m = parseMatch({ productId: "b1", variant: "جمله" }, items);
    const d = decidePricing(m.product!, m.variant);
    expect(d).toMatchObject({ path: "C09", price: 120 });
    const f = pricedFacts(bag, d);
    const v = verifyClaims("سعر الجملة 120 ج.م", {
      prices: f.variants.map((x) => x.price as number),
      numbers: [],
      phones: [],
      deliveryPromise: null,
    });
    expect(v.ok).toBe(true);
    expect(
      verifyClaims("قطاعي 150 ج.م", {
        prices: [120],
        numbers: [],
        phones: [],
        deliveryPromise: null,
      }).ok,
    ).toBe(false);
  });

  it("direct price answers directly (C03)", () => {
    expect(decidePricing(direct, null)).toEqual({ path: "C03", price: 90, variant: null });
  });

  it("no price anywhere hands to a human (K11)", () => {
    expect(decidePricing(none, null)).toEqual({ path: "K11" });
  });

  it("ignores ids outside the catalog", () => {
    expect(parseMatch({ productId: "fake" }, items).product).toBeNull();
  });
});

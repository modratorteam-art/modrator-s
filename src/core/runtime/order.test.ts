import { describe, expect, it } from "vitest";
import { emptyOrder, mergeOrder, missingOrder, normalizeOrderPhone, orderAmounts, orderRegion } from "./order";

describe("current-architecture order collection", () => {
  it("retains fields sent in separate messages and requests only missing fields", () => {
    const first = mergeOrder(emptyOrder(), { name: "أحمد محمد", quantity: 1 }, null, null).state;
    const second = mergeOrder(first, { phone: "01012345678" }, null, null).state;
    const third = mergeOrder(second, { region: "القاهرة", address: "شارع النصر عمارة 12" }, null, null).state;
    expect(third).toMatchObject({ name: "أحمد محمد", phone: "01012345678", quantity: 1, region: "القاهرة", address: "شارع النصر عمارة 12" });
    expect(missingOrder(second)).toEqual(["region", "address"]);
    expect(missingOrder(third)).toEqual([]);
  });
  it("keeps the selected variant and accepts a later correction", () => {
    const item = { id: "bag", name: "شنطة", price: null, variants: [] };
    const first = mergeOrder(emptyOrder(), { quantity: 1 }, item, { id: "retail", name: "بالقطعة", price: 220, stock: 4 }).state;
    expect(mergeOrder(first, { name: "أحمد" }, item, null).state.variantId).toBe("retail");
    expect(mergeOrder(first, { quantity: 2 }, item, null).state.quantity).toBe(2);
  });
  it("rejects bad phones without losing a prior valid number", () => {
    const first = mergeOrder(emptyOrder(), { phone: "01012345678" }, null, null).state;
    const result = mergeOrder(first, { phone: "123" }, null, null);
    expect(result.invalid).toEqual(["phone"]);
    expect(result.state.phone).toBe("01012345678");
    expect(normalizeOrderPhone("+٢٠ ١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
  });
  it("does not invent shipping for an unlisted region", () => {
    expect(orderRegion("الإسكندرية", [{ id: "cairo", name: "القاهرة", price: 60 }])).toBeNull();
  });
  it("computes the chosen retail price plus region shipping", () => {
    expect(orderAmounts(220, 1, 60)).toEqual({ subtotal: 220, shipping: 60, total: 280 });
  });
  it("cancels the draft without creating an order", () => {
    const result = mergeOrder({ ...emptyOrder(), active: true, quantity: 1 }, { cancel: true }, null, null);
    expect(result.cancelled).toBe(true);
    expect(result.state).toEqual(emptyOrder());
  });
});
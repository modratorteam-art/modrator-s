import { describe, expect, it } from "vitest";
import { manualStatusPatch, orderTotals, parseAmount, parseQuantity } from "./manual-edit";

describe("manual order/booking edits", () => {
  it("stamps a changed status as manual with the change time", () => {
    const now = new Date("2026-11-20T10:00:00Z");
    expect(manualStatusPatch("pending", "shipped", now)).toEqual({ status: "shipped", status_source: "manual", status_updated_at: "2026-11-20T10:00:00.000Z" });
  });
  it("keeps the original source when the status is unchanged", () => {
    expect(manualStatusPatch("confirmed", "confirmed")).toEqual({ status: "confirmed" });
  });
  it("rejects negative or non-numeric totals and treats empty as no total", () => {
    expect(parseAmount("-5")).toBe("invalid");
    expect(parseAmount("abc")).toBe("invalid");
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("150.5")).toBe(150.5);
  });
  it("accepts only whole quantities of at least one", () => {
    expect(parseQuantity("3")).toBe(3);
    expect(parseQuantity("0")).toBe("invalid");
    expect(parseQuantity("1.5")).toBe("invalid");
    expect(parseQuantity("")).toBe("invalid");
  });
  it("recomputes subtotal and total from edited lines plus shipping", () => {
    expect(orderTotals([{ quantity: 2, unit_price: 150 }, { quantity: 1, unit_price: 99.5 }], 50)).toEqual({ subtotal: 399.5, total: 449.5 });
    expect(orderTotals([{ quantity: 3, unit_price: 100 }], null)).toEqual({ subtotal: 300, total: 300 });
  });
  it("leaves the total manual when a line has no price or there are no lines", () => {
    expect(orderTotals([{ quantity: 1, unit_price: null }], 50)).toBeNull();
    expect(orderTotals([], 50)).toBeNull();
  });
});

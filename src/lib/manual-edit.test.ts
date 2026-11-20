import { describe, expect, it } from "vitest";
import { manualStatusPatch, parseAmount } from "./manual-edit";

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
});

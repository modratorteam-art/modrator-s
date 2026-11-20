import { describe, expect, it } from "vitest";
import { chooseFunding, grossCharge, isActualCost, round4, sellRatePerM, settlePaid, splitSupport, supportErrorMessage } from "./pricing";

describe("pricing formula", () => {
  it("1.50 USD/M at 100% margin and 50 EGP/USD sells at 150 EGP/M", () => {
    expect(sellRatePerM(1.5, 100, 50)).toBe(150);
  });
  it("input and output are priced separately", () => {
    const r = { inputEgpPerM: sellRatePerM(1.5, 100, 50), outputEgpPerM: sellRatePerM(6, 100, 50) };
    expect(grossCharge(1_000_000, 0, r)).toBe(150);
    expect(grossCharge(0, 1_000_000, r)).toBe(600);
    expect(grossCharge(10_000, 2_000, r)).toBe(2.7);
  });
  it("rounds only the final amount, half-up to 4 decimals", () => {
    expect(round4(0.00005)).toBe(0.0001);
    expect(grossCharge(1, 0, { inputEgpPerM: 150, outputEgpPerM: 0 })).toBe(0.0002);
  });
  it("rejects negative tokens", () => {
    expect(() => grossCharge(-1, 0, { inputEgpPerM: 1, outputEgpPerM: 1 })).toThrow();
  });
  it("only provider-reported prices count as actual cost", () => {
    expect(isActualCost("provider_actual")).toBe(true);
    expect(isActualCost("configured_rate")).toBe(false);
    expect(isActualCost("estimated")).toBe(false);
  });
});

describe("Rady Ads support", () => {
  it("10 EGP at 25% → user 7.50, Rady Ads 2.50", () => {
    expect(splitSupport(10, 25)).toEqual({ user: 7.5, support: 2.5 });
  });
  it("user + support always equals gross", () => {
    const g = 0.3333;
    const s = splitSupport(g, 33);
    expect(round4(s.user + s.support)).toBe(g);
  });
  it("support does not change the gross charge", () => {
    const r = { inputEgpPerM: 150, outputEgpPerM: 600 };
    expect(grossCharge(1000, 1000, r)).toBe(0.75);
  });
  it("maps database errors to Arabic messages", () => {
    expect(supportErrorMessage("ERROR: code_already_used")).toBe("تم تفعيل هذا الكود من قبل لهذا الحساب");
    expect(supportErrorMessage("code_exhausted")).toBe("وصل الكود إلى الحد الأقصى للتفعيل");
  });
});

describe("settlement", () => {
  it("collects the actual charge and releases the rest of the hold", () => {
    expect(settlePaid({ gross: 2, supportPercent: 0, held: 5, freeBalance: 10 })).toEqual({ user: 2, support: 0, collected: 2, uncollected: 0, released: 3 });
  });
  it("never collects more than hold + free balance (no negative balance)", () => {
    const s = settlePaid({ gross: 10, supportPercent: 0, held: 3, freeBalance: 2 });
    expect(s.collected).toBe(5);
    expect(s.uncollected).toBe(5);
  });
});

describe("funding choice", () => {
  it("trial is used first and paid balance is untouched", () => {
    expect(chooseFunding({ pricingEnabled: true, hasRate: true, trialTokens: 10, available: 100, estimate: 1 })).toBe("trial");
  });
  it("falls back to paid balance when trial is over", () => {
    expect(chooseFunding({ pricingEnabled: true, hasRate: true, trialTokens: 0, available: 1, estimate: 1 })).toBe("paid");
  });
  it("blocks when neither is enough", () => {
    expect(chooseFunding({ pricingEnabled: true, hasRate: true, trialTokens: 0, available: 0.04, estimate: 0.05 })).toBe("insufficient");
  });
  it("is free while pricing is disabled or the model has no approved rate", () => {
    expect(chooseFunding({ pricingEnabled: false, hasRate: true, trialTokens: 0, available: 0, estimate: 1 })).toBe("free");
    expect(chooseFunding({ pricingEnabled: true, hasRate: false, trialTokens: 0, available: 0, estimate: 1 })).toBe("free");
  });
});

import { describe, expect, it } from "vitest";
import { LeaseBusyError, leaseWaitDelays, renewIntervalMs } from "./lease";

describe("conversation lease timing", () => {
  it("backs off 250 → 500 → 1000ms and never waits longer than the limit", () => {
    const d = leaseWaitDelays(20_000);
    expect(d.slice(0, 4)).toEqual([250, 500, 1000, 1000]);
    expect(d.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(20_000);
    expect(d.reduce((a, b) => a + b, 0)).toBeGreaterThan(19_000);
  });
  it("no waiting when the limit is zero", () => {
    expect(leaseWaitDelays(0)).toEqual([]);
  });
  it("renews every 30s for the 90s lease (well before expiry)", () => {
    expect(renewIntervalMs(90)).toBe(30_000);
    expect(renewIntervalMs(9)).toBe(3_000);
  });
  it("busy error is retryable and names the wait", () => {
    const e = new LeaseBusyError("c1", 20_000);
    expect(e.name).toBe("LeaseBusyError");
    expect(e.message).toContain("20000");
  });
});

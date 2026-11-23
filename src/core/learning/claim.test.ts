import { describe, expect, it } from "vitest";
import { claimMarker, isActiveClaim, originalHoldReason, CLAIM_TTL_MS } from "./claim";

const t0 = new Date("2026-11-23T21:00:00.000Z");

describe("background approval claim", () => {
  it("hides a card the moment approval is claimed", () => {
    expect(isActiveClaim(claimMarker("لا توجد معلومة", t0), new Date(t0.getTime() + 1000))).toBe(true);
  });
  it("shows the card again when the background run never finished within 5 minutes", () => {
    expect(isActiveClaim(claimMarker(null, t0), new Date(t0.getTime() + CLAIM_TTL_MS))).toBe(false);
    expect(CLAIM_TTL_MS).toBe(300_000);
  });
  it("treats ordinary hold reasons as unclaimed", () => {
    expect(isActiveClaim("لا توجد معلومة", t0)).toBe(false);
    expect(isActiveClaim(null, t0)).toBe(false);
  });
  it("restores the original reason, including reasons that contain a bar", () => {
    expect(originalHoldReason(claimMarker("سبب | فرعي", t0))).toBe("سبب | فرعي");
    expect(originalHoldReason(claimMarker(null, t0))).toBeNull();
    expect(originalHoldReason("سبب عادي")).toBe("سبب عادي");
  });
});

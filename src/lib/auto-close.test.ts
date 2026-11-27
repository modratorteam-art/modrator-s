import { describe, expect, it, vi } from "vitest";
import { AUTO_CLOSE_MS, sweepIdleThrottled } from "./channels.server";

describe("conversation auto-close", () => {
  it("closes after 15 minutes without a customer reply", () => {
    expect(AUTO_CLOSE_MS).toBe(15 * 60 * 1000);
  });

  it("an inbound message triggers the idle sweep, at most once per minute", async () => {
    const limit = vi.fn(async () => ({ data: [], error: null }));
    const chain: any = { select: () => chain, eq: () => chain, lte: () => chain, limit };
    const db: any = { from: () => chain };
    const t = 10_000_000_000;
    await sweepIdleThrottled(db, t);
    await sweepIdleThrottled(db, t + 30_000);
    expect(limit).toHaveBeenCalledTimes(1);
    await sweepIdleThrottled(db, t + 61_000);
    expect(limit).toHaveBeenCalledTimes(2);
  });
});

import { describe, expect, it, vi } from "vitest";
import { AUTO_CLOSE_MS, closeIdleConversations, sweepIdleThrottled } from "./channels.server";

const dbFor = (rpc: unknown) =>
  ({ rpc }) as unknown as Parameters<typeof closeIdleConversations>[0];

describe("conversation auto-close", () => {
  it("closes after 15 minutes without a customer reply", () => {
    expect(AUTO_CLOSE_MS).toBe(15 * 60 * 1000);
  });

  it("an inbound message triggers the idle sweep, at most once per minute", async () => {
    const rpc = vi.fn(async () => ({ data: 0, error: null }));
    const db = dbFor(rpc);
    const t = 10_000_000_000;
    await sweepIdleThrottled(db, t);
    await sweepIdleThrottled(db, t + 30_000);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("close_idle_conversations");
    await sweepIdleThrottled(db, t + 61_000);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("returns the number of rows closed by the atomic database operation", async () => {
    const rpc = vi.fn(async () => ({ data: 3, error: null }));
    await expect(closeIdleConversations(dbFor(rpc))).resolves.toBe(3);
  });

  it("surfaces database errors rather than reporting a successful sweep", async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: "database unavailable" } }));
    await expect(closeIdleConversations(dbFor(rpc))).rejects.toThrow("database unavailable");
  });
});

import { describe, expect, it } from "vitest";
import { ttlCache } from "./ttl-cache";

describe("ttlCache", () => {
  it("reuses the value inside the TTL and reloads after it", async () => {
    let t = 0, loads = 0;
    const c = ttlCache<number>(30_000, () => t);
    const load = async () => ++loads;
    expect(await c.get(load)).toBe(1);
    t = 29_999; expect(await c.get(load)).toBe(1);
    t = 30_000; expect(await c.get(load)).toBe(2);
  });
  it("invalidate forces a fresh load (same instance sees changes immediately)", async () => {
    let loads = 0;
    const c = ttlCache<number>(60_000, () => 0);
    await c.get(async () => ++loads);
    c.invalidate();
    expect(await c.get(async () => ++loads)).toBe(2);
  });
  it("concurrent callers share one load", async () => {
    let loads = 0;
    const c = ttlCache<number>(60_000, () => 0);
    const [a, b] = await Promise.all([c.get(async () => ++loads), c.get(async () => ++loads)]);
    expect([a, b, loads]).toEqual([1, 1, 1]);
  });
  it("a failed load is not cached", async () => {
    const c = ttlCache<number>(60_000, () => 0);
    await expect(c.get(async () => { throw new Error("x"); })).rejects.toThrow("x");
    expect(await c.get(async () => 7)).toBe(7);
  });
});

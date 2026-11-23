import { describe, expect, it, vi } from "vitest";
import { afterResponse, deferOrRun } from "./background.server";

describe("post-acknowledgement processing", () => {
  it("does not make the webhook wait for processing when the host can continue in background", async () => {
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const waitUntil = vi.fn();
    const req = Object.assign(new Request("https://x.test"), { waitUntil });
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const mode = await afterResponse(req, "t", () => slow);
    expect(mode).toBe("deferred");
    expect(waitUntil).toHaveBeenCalledTimes(1);
    release();
  });
  it("falls back to processing inline when no background support exists", async () => {
    const done = vi.fn();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const mode = await afterResponse(new Request("https://x.test"), "t", async () => { done(); });
    expect(mode).toBe("inline");
    expect(done).toHaveBeenCalled();
  });
  it("never throws when processing fails (event stays pending for recovery)", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    await expect(afterResponse(new Request("https://x.test"), "t", async () => { throw new Error("boom"); })).resolves.toBe("inline");
  });
});

describe("user-triggered background work", () => {
  it("returns at once and keeps working in the background when the host supports it", async () => {
    const waitUntil = vi.fn();
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const req = Object.assign(new Request("https://x.test"), { waitUntil });
    await expect(deferOrRun(req, "t", () => new Promise(() => undefined))).resolves.toEqual({ deferred: true });
    expect(waitUntil).toHaveBeenCalledTimes(1);
  });
  it("runs inline with the result and the error when there is no background support", async () => {
    await expect(deferOrRun(new Request("https://x.test"), "t", async () => 7)).resolves.toEqual({ deferred: false, value: 7 });
    await expect(deferOrRun(null, "t", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
  });
});

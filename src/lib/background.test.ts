import { describe, expect, it, vi } from "vitest";
import { afterResponse } from "./background.server";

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

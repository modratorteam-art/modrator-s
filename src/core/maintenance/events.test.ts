import { beforeEach, describe, expect, it, vi } from "vitest";

const { recovery, pixels, outbox, productOutbox } = vi.hoisted(() => ({
  recovery: vi.fn(),
  pixels: vi.fn(),
  outbox: vi.fn(),
  productOutbox: vi.fn(),
}));
vi.mock("@/lib/channels.server", () => ({ recoverDue: recovery }));
vi.mock("@/lib/pixel.server", () => ({ dispatchPixelEvents: pixels }));
vi.mock("@/lib/dafter-sync.server", () => ({ processDafterOutboxBatch: outbox }));
vi.mock("@/lib/dafter-product-sync.server", () => ({
  processDafterProductOutboxBatch: productOutbox,
}));

describe("event-driven maintenance", () => {
  beforeEach(() => {
    vi.resetModules();
    recovery.mockReset().mockResolvedValue({ recovered: 1 });
    pixels.mockReset().mockResolvedValue({ sent: 2 });
    outbox.mockReset().mockResolvedValue({ claimed: 1, sent: 1, failed: 0 });
    productOutbox.mockReset().mockResolvedValue({ claimed: 1, sent: 1, failed: 0 });
  });

  it("drains due deliveries, pixels and Dafter outbox when an event invokes it", async () => {
    const { runEventMaintenance } = await import("@/lib/maintenance.server");
    const db = {} as Parameters<typeof runEventMaintenance>[0];
    const result = await runEventMaintenance(db);
    expect(result).toMatchObject({
      recovered: { recovered: 1 },
      pixel: { sent: 2 },
      dafter: { sent: 1 },
    });
    expect(recovery).toHaveBeenCalledWith(db, 25);
    expect(pixels).toHaveBeenCalledWith(db, { limit: 100 });
    expect(outbox).toHaveBeenCalledWith(db, 25);
    expect(productOutbox).toHaveBeenCalledWith(db, 25);
  });

  it("coalesces bursts of events instead of starting duplicate maintenance", async () => {
    const { runEventMaintenance } = await import("@/lib/maintenance.server");
    const db = {} as Parameters<typeof runEventMaintenance>[0];
    await Promise.all([runEventMaintenance(db), runEventMaintenance(db)]);
    expect(outbox).toHaveBeenCalledOnce();
  });
});

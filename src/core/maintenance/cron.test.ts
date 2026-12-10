import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleMaintenance } from "@/routes/api/public/cron/workflow-timeouts";
const { recovery, pixels, outbox } = vi.hoisted(() => ({ recovery: vi.fn(), pixels: vi.fn(), outbox: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/lib/channels.server", () => ({ recoverDue: recovery }));
vi.mock("@/lib/pixel.server", () => ({ dispatchPixelEvents: pixels }));
vi.mock("@/lib/dafter-sync.server", () => ({ processDafterOutboxBatch: outbox }));
describe("maintenance authentication", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "fixture-cron-secret");
    recovery.mockReset().mockResolvedValue({ recovered: 0 });
    pixels.mockReset().mockResolvedValue({ sent: 0 });
    outbox.mockReset().mockResolvedValue({ claimed: 1, sent: 1, failed: 0 });
  });
  afterEach(() => vi.unstubAllEnvs());
  it.each(["GET", "POST"])("allows a %s bearing the configured secret", async (method) => {
    const result = await handleMaintenance(new Request("https://example.test/cron", {
      method, headers: { authorization: "Bearer fixture-cron-secret" },
    }));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ dafter: { claimed: 1, sent: 1, failed: 0 } });
    expect(outbox).toHaveBeenCalledOnce();
  });
  it("preserves the legacy x-cron-secret header", async () => {
    expect((await handleMaintenance(new Request("https://example.test/cron", {
      method: "POST", headers: { "x-cron-secret": "fixture-cron-secret" },
    }))).status).toBe(200);
  });
  it.each([{}, { authorization: "Bearer wrong" }, { "x-cron-secret": "wrong" }])("rejects an unauthorized call", async (headers) => {
    expect((await handleMaintenance(new Request("https://example.test/cron", { headers }))).status).toBe(403);
    expect(outbox).not.toHaveBeenCalled();
    expect(recovery).not.toHaveBeenCalled();
  });
  it("fails closed when no secret is configured", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await handleMaintenance(new Request("https://example.test/cron"))).status).toBe(503);
    expect(outbox).not.toHaveBeenCalled();
  });
});

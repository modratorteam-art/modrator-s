import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDafterSignature } from "./signature";
import { handleDafterDeliveryCatalogWebhook } from "@/routes/api/public/integrations/dafter/delivery-catalog-webhook";

const { mockFrom, mockRpc, mockSecret } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockSecret: vi.fn(async () => "webhook-test-secret-0123456789"),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom, rpc: mockRpc },
}));
vi.mock("@/lib/dafter-config.server", () => ({
  getConfiguredDafterWebhookSecret: mockSecret,
}));
vi.mock("@/lib/maintenance.server", () => ({ runEventMaintenance: vi.fn(async () => ({})) }));

const secret = "webhook-test-secret-0123456789";
const installationId = "44444444-4444-4444-8444-444444444444";
const eventId = "55555555-5555-4555-8555-555555555555";
const governorateId = "11111111-1111-4111-8111-111111111111";
const idempotencyKey = `modrator:governorate:${governorateId}:9007199254740993`;
const event = {
  event_type: "governorate.upsert",
  installation_id: installationId,
  event_id: eventId,
  idempotency_key: idempotencyKey,
  governorate: {
    governorate_id: governorateId,
    name: "القاهرة",
    is_active: true,
    version: "9007199254740993",
    updated_at: "2026-12-06T18:00:00.000Z",
  },
};

function mockDatabase({
  installation = {
    id: installationId,
    workspace_id: "66666666-6666-4666-8666-666666666666",
    status: "active",
    user_id: "77777777-7777-4777-8777-777777777777",
  },
  connection = { status: "connected", scopes: ["delivery_catalog:read"] },
  result = { accepted: true, duplicate: false, applied: true },
  rpcError = null,
}: {
  installation?: Record<string, unknown> | null;
  connection?: Record<string, unknown> | null;
  result?: Record<string, unknown>;
  rpcError?: { message: string; code?: string } | null;
} = {}) {
  mockFrom.mockImplementation((table: string) => {
    const value = table === "dafter_workspace_installations" ? installation : connection;
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => ({ data: value, error: null }),
    };
    return builder;
  });
  mockRpc.mockResolvedValue({ data: result, error: rpcError });
}

async function requestFor(
  body: unknown = event,
  headers: Record<string, string> = {},
  sign = true,
): Promise<Request> {
  const raw = typeof body === "string" ? body : JSON.stringify(body);
  const signature = sign ? await createDafterSignature(raw, secret) : "sha256=bad";
  return new Request(
    "https://modrator.example/api/public/integrations/dafter/delivery-catalog-webhook",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-modrator-signature": signature,
        "idempotency-key": idempotencyKey,
        ...headers,
      },
      body: raw,
    },
  );
}

describe("Dafter delivery catalog webhook route", () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockRpc.mockReset();
    mockSecret.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is open without any setting and closes only when explicitly disabled", async () => {
    mockFrom.mockImplementation(() => { throw new Error("reached database"); });
    await expect(handleDafterDeliveryCatalogWebhook(await requestFor())).rejects.toThrow("reached database");
    mockFrom.mockReset();
  });

  it("fails closed when disabled and rejects an invalid raw-body HMAC before database access", async () => {
    vi.stubEnv("DAFTER_DELIVERY_CATALOG_WEBHOOK_ENABLED", "false");
    const disabled = await handleDafterDeliveryCatalogWebhook(await requestFor());
    expect(disabled.status).toBe(503);
    expect(mockFrom).not.toHaveBeenCalled();

    vi.unstubAllEnvs();
    const invalid = await handleDafterDeliveryCatalogWebhook(await requestFor(event, {}, false));
    expect(invalid.status).toBe(401);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("requires the idempotency header to match the signed event payload", async () => {
    const response = await handleDafterDeliveryCatalogWebhook(
      await requestFor(event, { "idempotency-key": "different-key" }),
    );
    expect(response.status).toBe(400);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("rejects an unregistered installation and a connection missing the OAuth scope", async () => {
    mockDatabase({ installation: null });
    expect((await handleDafterDeliveryCatalogWebhook(await requestFor())).status).toBe(404);

    mockFrom.mockReset();
    mockDatabase({ connection: { status: "connected", scopes: ["user:profile"] } });
    expect((await handleDafterDeliveryCatalogWebhook(await requestFor())).status).toBe(403);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("applies a valid event through the workspace-bound RPC with the exact signed payload", async () => {
    mockDatabase();
    const response = await handleDafterDeliveryCatalogWebhook(await requestFor());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      accepted: true,
      duplicate: false,
      applied: true,
    });
    expect(mockRpc).toHaveBeenCalledOnce();
    const call = mockRpc.mock.calls[0];
    if (!call) throw new Error("Missing catalog RPC call");
    const [rpcName, args] = call;
    expect(rpcName).toBe("apply_dafter_delivery_catalog_event");
    expect(args).toMatchObject({
      p_workspace_id: "66666666-6666-4666-8666-666666666666",
      p_installation_id: installationId,
      p_event_id: eventId,
      p_idempotency_key: idempotencyKey,
      p_event_type: "governorate.upsert",
      p_payload: event,
    });
    expect(args["p_payload_hash"]).toMatch(/^[0-9a-f]{64}$/);
  });

  it("acknowledges duplicate retries safely and reports stale versions as accepted but unapplied", async () => {
    mockDatabase({ result: { accepted: true, duplicate: true, applied: false } });
    const duplicate = await handleDafterDeliveryCatalogWebhook(await requestFor());
    expect(duplicate.status).toBe(200);
    await expect(duplicate.json()).resolves.toMatchObject({ duplicate: true, applied: false });

    mockDatabase({
      result: { accepted: true, duplicate: false, applied: false, reason: "stale_version" },
    });
    const stale = await handleDafterDeliveryCatalogWebhook(await requestFor());
    expect(stale.status).toBe(409);
    await expect(stale.json()).resolves.toMatchObject({
      accepted: true,
      applied: false,
      reason: "stale_version",
    });
  });
});

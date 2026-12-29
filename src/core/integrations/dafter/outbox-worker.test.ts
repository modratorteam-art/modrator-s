import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DAFTER_OUTBOX_MAX_ATTEMPTS,
  DAFTER_OUTBOUND_URL,
  FATAL_HTTP_STATUSES,
  getDafterOutboundUrl,
  processDafterOutboxBatch,
} from "@/lib/dafter-sync.server";
import { verifyDafterSignature } from "./signature";
const { from, rpc, token, secret, resolveZone } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  token: vi.fn(),
  secret: vi.fn(),
  resolveZone: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from, rpc } }));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: token }));
vi.mock("@/lib/dafter-config.server", () => ({
  DAFTER_DEFAULT_ORIGIN: "https://dafter.example",
  getConfiguredDafterWebhookSecret: secret,
}));
vi.mock("@/lib/dafter-zone-resolver.server", () => ({ resolveDafterOrderZone: resolveZone }));
const signatureMaterial = "fixture-signature-material-0123456789012345";
const order = {
  id: "order-1",
  workspace_id: "workspace-1",
  status: "pending",
  status_source: "manual",
  reference: null,
  total: 60,
  subtotal: 50,
  shipping_amount: 10,
  recipient_name: "عميل",
  phone: null,
  shipping_city: null,
  shipping_address: null,
  order_items: [
    { id: "line", item_id: "item", variant_id: null, quantity: 2, unit_price: 25, unit_cost: 10 },
  ],
};
const merchant = { workspace_id: "workspace-1", store_name: "Store", contact_phone: null };
let event: Record<string, unknown>;
let installation: Record<string, unknown> | null;
let connection: Record<string, unknown>;
let role: boolean;
let saveError: boolean;
let saved: Record<string, unknown> | null;
let filters: Record<string, unknown>;
let quarantineUpdate: Record<string, unknown> | null;
let quarantineFilters: Record<string, unknown>;
const settle = () => rpc.mock.calls.find(([name]) => name === "settle_dafter_outbox_event_v2")?.[1];
beforeEach(() => {
  event = {
    id: "event-1",
    workspace_id: "workspace-1",
    order_id: "order-1",
    event_type: "order.created",
    attempts: 3,
    installation_id: "install-1",
    idempotency_key: "modrator:order-event:event-1",
    created_at: "2026-12-11T01:00:00Z",
    payload: {
      snapshot_version: 1,
      installation_id: "install-1",
      order: structuredClone(order),
      merchant,
    },
  };
  installation = { id: "install-1", user_id: "admin-not-owner", status: "active" };
  connection = { status: "connected", scopes: ["orders:write"] };
  role = true;
  saveError = false;
  saved = null;
  filters = {};
  quarantineUpdate = null;
  quarantineFilters = {};
  from.mockReset();
  rpc.mockReset();
  token.mockReset().mockResolvedValue("fixture-token");
  secret.mockReset().mockResolvedValue(signatureMaterial);
  resolveZone.mockReset().mockResolvedValue("auto-zone");
  from.mockImplementation((table: string) => {
    const builder = {
      select: () => builder,
      eq: (key: string, value: unknown) => {
        if (table === "dafter_workspace_installations") filters[key] = value;
        if (table === "dafter_outbox_events" && quarantineUpdate) quarantineFilters[key] = value;
        return builder;
      },
      update: (patch: Record<string, unknown>) => {
        saved = patch;
        if (table === "dafter_outbox_events" && "next_attempt_at" in patch) {
          quarantineUpdate = patch;
          quarantineFilters = {};
        }
        return builder;
      },
      maybeSingle: async () => ({
        data:
          table === "dafter_workspace_installations"
            ? installation
            : table === "dafter_delivery_zones"
              ? { id: "zone-row", governorate_id: "gov-row" }
              : table === "dafter_governorates"
                ? { is_active: true }
                : connection,
        error: null,
      }),
      then: (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ error: saveError ? { code: "XX000" } : null }).then(resolve),
    };
    return builder;
  });
  rpc.mockImplementation(async (name: string) => ({
    data:
      name === "claim_dafter_outbox_batch_v2"
        ? [event]
        : name === "has_workspace_role"
          ? role
          : true,
    error: null,
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ received: true })),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const run = () => processDafterOutboxBatch({ from, rpc });
describe("snapshot-based Dafter outbox", () => {
  it("bounds a batch to 100 and handles an empty queue", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await processDafterOutboxBatch({ from, rpc }, 500)).toEqual({
      claimed: 0,
      sent: 0,
      failed: 0,
    });
    expect(rpc).toHaveBeenCalledWith("claim_dafter_outbox_batch_v2", {
      p_limit: 100,
      p_lock_seconds: 120,
    });
    expect(from).not.toHaveBeenCalled();
  });
  it("fails closed on a claim error", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(run()).rejects.toThrow("تعذر حجز");
  });
  it("uses the authorized admin installation, not the workspace owner", async () => {
    expect(await run()).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(token).toHaveBeenCalledWith("admin-not-owner");
    expect(filters).toEqual({ workspace_id: "workspace-1", status: "active", id: "install-1" });
    expect(rpc).toHaveBeenCalledWith("has_workspace_role", {
      _ws: "workspace-1",
      _user: "admin-not-owner",
      _roles: ["owner", "admin"],
    });
  });
  it("signs the entire envelope and mirrors the signed identities in headers", async () => {
    await run();
    const call = vi.mocked(fetch).mock.calls[0];
    if (!call) throw new Error("Missing send");
    expect(String(call[0])).toBe(DAFTER_OUTBOUND_URL);
    const headers = new Headers(call[1]?.headers);
    const body = String(call[1]?.body);
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({
      schema_version: 1,
      event_id: "event-1",
      installation_id: "install-1",
      event_type: "order.created",
      idempotency_key: event["idempotency_key"],
    });
    expect(headers.get("idempotency-key")).toBe(payload.idempotency_key);
    expect(headers.get("x-dafter-installation-id")).toBe(payload.installation_id);
    expect(
      await verifyDafterSignature(body, headers.get("x-modrator-signature"), signatureMaterial),
    ).toBe(true);
    expect(
      await verifyDafterSignature(
        body.replace('"quantity":2', '"quantity":3'),
        headers.get("x-modrator-signature"),
        signatureMaterial,
      ),
    ).toBe(false);
  });
  it("never queries live order, customer or item rows", async () => {
    await run();
    expect(from.mock.calls.map(([table]) => table)).not.toContain("orders");
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body));
    expect(body.items[0].quantity).toBe(2);
    expect(body.event).toBe("order.created");
  });
  it("retries the exact saved envelope and stable key", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("temporary", { status: 503 }));
    await run();
    const first = String(vi.mocked(fetch).mock.calls[0]?.[1]?.body);
    expect(saved).not.toBeNull();
    event["payload"] = saved?.["payload"];
    event["attempts"] = 4;
    await run();
    expect(String(vi.mocked(fetch).mock.calls[1]?.[1]?.body)).toBe(first);
    expect(settle()).toMatchObject({
      p_status: "failed",
      p_response_status: 503,
      p_backoff_seconds: 120,
    });
  });
  it("quarantines an event after the eighth failed attempt", async () => {
    event["attempts"] = DAFTER_OUTBOX_MAX_ATTEMPTS;
    vi.mocked(fetch).mockResolvedValueOnce(new Response("still unavailable", { status: 503 }));
    expect(await run()).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(settle()).toMatchObject({
      p_status: "dead_letter",
      p_response_status: 503,
      p_backoff_seconds: 0,
    });
    expect(String(settle()?.["p_error"])).toContain("Quarantined (DLQ):");
    expect(quarantineUpdate).toBeNull();
  });
  it.each([...FATAL_HTTP_STATUSES])(
    "quarantines fatal HTTP %i on the first attempt",
    async (status) => {
      event["attempts"] = 1;
      vi.mocked(fetch).mockResolvedValueOnce(new Response("permanent rejection", { status }));
      expect(await run()).toEqual({ claimed: 1, sent: 0, failed: 1 });
      expect(settle()).toMatchObject({
        p_status: "dead_letter",
        p_response_status: status,
        p_backoff_seconds: 0,
      });
      expect(String(settle()?.["p_error"])).toContain(
        `Quarantined (DLQ): رفض Dafter الطلب برمز HTTP ${status}`,
      );
      expect(quarantineUpdate).toBeNull();
    },
  );
  it("keeps HTTP 429 eligible for retry instead of quarantining it", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    await run();
    expect(settle()).toMatchObject({
      p_status: "failed",
      p_response_status: 429,
      p_backoff_seconds: 120,
    });
    expect(quarantineUpdate).toBeNull();
  });
  it("does not fabricate a snapshot for legacy null events", async () => {
    event["payload"] = null;
    expect((await run()).failed).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
  });
  it("rejects a snapshot belonging to another workspace", async () => {
    event["payload"] = {
      snapshot_version: 1,
      order: { ...order, workspace_id: "other" },
      merchant,
    };
    await run();
    expect(fetch).not.toHaveBeenCalled();
    expect(token).not.toHaveBeenCalled();
  });
  it("rejects unsupported events into dead letter", async () => {
    event["event_type"] = "unknown";
    await run();
    expect(fetch).not.toHaveBeenCalled();
    expect(settle()).toMatchObject({ p_status: "dead_letter", p_backoff_seconds: 0 });
  });
  it("does not send when the installation is missing", async () => {
    installation = null;
    await run();
    expect(token).not.toHaveBeenCalled();
  });
  it("does not send after the installer loses workspace admin membership", async () => {
    role = false;
    await run();
    expect(token).not.toHaveBeenCalled();
  });
  it("does not send through a disconnected account", async () => {
    connection = { status: "revoked" };
    await run();
    expect(token).not.toHaveBeenCalled();
  });
  it("requires orders:write before sending an order", async () => {
    connection = { status: "connected", scopes: ["user:profile", "delivery_catalog:read"] };
    expect(await run()).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(token).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(String(settle()?.["p_error"])).toContain("orders:write");
  });
  it("does not send until the envelope has persisted", async () => {
    saveError = true;
    await run();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("does not invent a shared secret when setup is missing", async () => {
    secret.mockRejectedValueOnce(new Error("حماية الربط غير مجهزة"));
    expect(await run()).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(fetch).not.toHaveBeenCalled();
    expect(settle()).toMatchObject({ p_status: "failed", p_response_status: null });
  });
  it("records a signature mismatch safely and does not repeatedly send the rejected event", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json(
        { error: "invalid_signature", details: "private-test-content" },
        { status: 401 },
      ),
    );
    await run();
    expect(String(settle()?.["p_error"])).toContain("حماية الربط");
    expect(String(settle()?.["p_error"])).not.toContain("private-test-content");
    expect(settle()).toMatchObject({ p_status: "dead_letter", p_backoff_seconds: 0 });
    expect(quarantineUpdate).toBeNull();
  });
  it("settles network failures with exponential backoff", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("network unavailable"));
    await run();
    expect(settle()).toMatchObject({ p_status: "failed", p_backoff_seconds: 120 });
  });
  it("auto-resolves and freezes a Dafter zone for an unmapped shipping region", async () => {
    await run();
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body));
    expect(resolveZone).toHaveBeenCalledWith(
      expect.anything(),
      "workspace-1",
      "admin-not-owner",
      body.customer,
    );
    expect(body.delivery_zone_id).toBe("auto-zone");
    expect(body.data.delivery_zone_id).toBe("auto-zone");
    expect(saved?.["payload"]).toMatchObject({ delivery_zone_id: "auto-zone" });
  });
  it("settles an inbound-origin snapshot without sending it back", async () => {
    event["payload"] = {
      snapshot_version: 1,
      installation_id: "install-1",
      order: { ...order, status_source: "dafter" },
      merchant,
    };
    expect((await run()).sent).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("uses the configurable HTTPS endpoint and rejects unsafe endpoints", () => {
    vi.stubEnv("DAFTER_OUTBOUND_URL", "https://dafter.example/orders");
    expect(getDafterOutboundUrl()).toBe("https://dafter.example/orders");
    vi.stubEnv("DAFTER_OUTBOUND_URL", "http://localhost/orders");
    expect(getDafterOutboundUrl).toThrow();
  });
});

it("classifies shipping fee errors as permanent and inactive connections as temporary", async () => {
  const mod = await import("@/lib/dafter-sync.server");
  expect(mod.isPermanentDafterError("رسوم الشحن غير محفوظة للطلب", null, 1)).toBe(true);
  expect(mod.isPermanentDafterError("اتصال Dafter لصاحب التثبيت غير نشط", null, 8)).toBe(false);
  expect(mod.isPermanentDafterError("تعذر تجديد اتصال Dafter مؤقتاً؛ ستُعاد المحاولة", null, 8)).toBe(
    false,
  );
});

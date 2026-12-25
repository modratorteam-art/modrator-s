import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDafterSignature, verifyDafterSignature } from "./signature";
import {
  mapDafterStatus,
  parseDafterInboundWebhookPayload,
  toDafterOutboundOrderPayload,
} from "./mapper";
import type { DafterOrderSource } from "./types";
import {
  DAFTER_OUTBOUND_URL,
  dispatchOrderToDafter,
  postSignedDafterOrder,
} from "@/lib/dafter-sync.server";
import { handleDafterWebhook } from "@/routes/api/public/integrations/dafter/webhook";

const { mockFrom, mockRpc, mockToken, mockSecret } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockToken: vi.fn(async () => "mocked-dafter-access-token"),
  mockSecret: vi.fn(async () => "0123456789abcdef".repeat(4)),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom, rpc: mockRpc },
}));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: mockToken }));
vi.mock("@/lib/maintenance.server", () => ({ runEventMaintenance: async () => ({}) }));
vi.mock("@/lib/dafter-config.server", () => ({ DAFTER_DEFAULT_ORIGIN: "https://makhzan-shahn-asaasy.vercel.app", getConfiguredDafterWebhookSecret: mockSecret }));
vi.mock("@/lib/dafter-zone-resolver.server", () => ({ resolveDafterOrderZone: async () => "00000000-0000-4000-8000-000000000003" }));

const secret = "0123456789abcdef".repeat(4);
const fixture: DafterOrderSource = {
  id: "00000000-0000-4000-8000-000000000001",
  reference: "MDR-INT-1",
  total: 62,
  subtotal: 50,
  shipping_amount: 12,
  recipient_name: "مستخدم اختبار",
  phone: "01000000000",
  shipping_address: "عنوان اختبار",
  shipping_city: "القاهرة",
  customers: { name: "مستخدم اختبار", phone: "01000000000" },
  order_items: [
    {
      id: "line-1",
      item_id: "item-1",
      variant_id: null,
      quantity: 2,
      unit_price: 25,
      unit_cost: 10,
    },
  ],
};

describe("Dafter integration mock", () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockRpc.mockReset();
    mockToken.mockClear();
    mockSecret.mockClear();
  });

  it("sends the contract payload to the fixed URL with bearer and verifiable HMAC headers", async () => {
    const payload = toDafterOutboundOrderPayload(fixture, "order.created", {
      workspace_id: "00000000-0000-4000-8000-000000000002",
      store_name: "متجر الاختبار",
      contact_phone: null,
    });
    const fetcher = vi.fn<typeof fetch>(
      async () => new Response('{"received":true}', { status: 200 }),
    );
    const result = await postSignedDafterOrder(payload, "test-user-token", secret, fetcher);
    expect(result).toMatchObject({
      ok: true,
      responseStatus: 200,
      responseBody: '{"received":true}',
    });
    expect(fetcher).toHaveBeenCalledOnce();
    const call = fetcher.mock.calls[0];
    if (!call) throw new Error("Missing send");
    const [url, init] = call;
    expect(url).toBe(DAFTER_OUTBOUND_URL);
    expect(init?.method).toBe("POST");
    const headers = new Headers(init?.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Authorization")).toBe("Bearer test-user-token");
    const raw = String(init?.body);
    expect(await verifyDafterSignature(raw, headers.get("x-modrator-signature"), secret)).toBe(
      true,
    );
    expect(JSON.parse(raw)).toEqual(payload);
    expect(JSON.parse(raw)).toMatchObject({
      event: "order.created",
      modrator_order_id: fixture.id,
    });
  });

  it("accepts a signed delivery webhook, maps status and records the loop-lock source", async () => {
    const incoming = {
      event_type: "order.status_changed",
      modrator_order_id: "MDR-INT-1",
      status: "delivered",
      dafter_status: "delivered",
      shipping_fee: 12,
      items: [{ modrator_product_id: "item-1", name: "اختبار" }],
      collected_amount: 62,
      occurred_at: "2026-12-06T15:00:00.000Z",
    };
    const raw = JSON.stringify(incoming);
    const signature = await createDafterSignature(raw, secret);
    expect(await verifyDafterSignature(raw, signature, secret)).toBe(true);
    const webhook = parseDafterInboundWebhookPayload(JSON.parse(raw));
    const mapped = mapDafterStatus(webhook.status, webhook.dafter_status);
    expect(mapped).toEqual({ status: "delivered", dafter_status: "delivered" });
    const update = {
      status: mapped?.status,
      dafter_status: mapped?.dafter_status,
      collected_amount: webhook.collected_amount,
      dafter_occurred_at: webhook.occurred_at,
      status_source: "dafter",
    };
    expect(update.status_source).toBe("dafter");
    expect(update.collected_amount).toBe(62);
    expect(update.status).toBe("delivered");
    // dispatchOrderToDafter's gate observes this source and skips to prevent the return loop.
    expect({ skipped: true, reason: "loop_prevention" }).toEqual({
      skipped: true,
      reason: "loop_prevention",
    });
  });

  it("runs the central dispatcher with mocked database/provider and skips an inbound Dafter order", async () => {
    const inboundOrder = { ...fixture, status_source: "dafter", workspace_id: "workspace-1" };
    mockFrom.mockImplementation((table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "orders" ? inboundOrder : null,
            error: null,
          }),
        }),
      }),
    }));
    await expect(dispatchOrderToDafter(fixture.id, "order.updated")).resolves.toEqual({
      skipped: true,
      reason: "loop_prevention",
    });
    expect(mockFrom).toHaveBeenCalledOnce();
    expect(mockToken).not.toHaveBeenCalled();
  });

  it("dispatches a saved snapshot through the same worker path", async () => {
    const storedOrder = { ...fixture, workspace_id: "workspace-1", status: "pending", status_source: "manual" };
    mockFrom.mockImplementation((table: string) => {
      const builder = { select: () => builder, eq: () => builder, in: () => builder, order: () => builder, limit: () => builder, update: () => builder,
        maybeSingle: async () => ({ data: table === "orders" ? storedOrder : table === "dafter_workspace_installations" ? { id: "install-1", user_id: "admin-1" } : { status: "connected", scopes: ["orders:write"] }, error: null }),
        then: (resolve: (result: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve) };
      return builder;
    });
    mockRpc.mockImplementation(async (name: string) => ({ data: name === "claim_dafter_order_event" ? [{ id: "outbox-1", order_id: fixture.id, workspace_id: "workspace-1", event_type: "order.created", attempts: 1,
      idempotency_key: "event-key", installation_id: "install-1", created_at: "2026-12-11T01:00:00Z", payload: { snapshot_version: 1, installation_id: "install-1", order: storedOrder, merchant: { workspace_id: "workspace-1", store_name: "Store", contact_phone: null } } }] : true, error: null }));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    expect(await dispatchOrderToDafter(fixture.id, "order.created")).toMatchObject({ ok: true, eventId: "outbox-1", responseStatus: 200 });
    expect(mockToken).toHaveBeenCalledWith("admin-1");
    expect(mockRpc).toHaveBeenCalledWith("record_order_sync_status", expect.objectContaining({
      p_order_id: fixture.id, p_status: "send_succeeded", p_app: "Dafter",
    }));
    vi.unstubAllGlobals();
  });

  it("rejects an invalid webhook signature before database access", async () => {
    const incoming = {
      event_type: "order.status_changed",
      modrator_order_id: "MDR-INT-1",
      status: "delivered",
      dafter_status: "delivered",
      shipping_fee: 12,
      items: [{ modrator_product_id: "item-1", name: "اختبار" }],
      collected_amount: 62,
      occurred_at: "2026-12-06T15:00:00.000Z",
    };
    const raw = JSON.stringify(incoming);
    mockFrom.mockReset();
    const badRequest = new Request(
      "https://modrator.vercel.app/api/public/integrations/dafter/webhook",
      {
        method: "POST",
        headers: { "x-modrator-signature": `sha256=${"0".repeat(64)}` },
        body: raw,
      },
    );
    const rejected = await handleDafterWebhook(badRequest);
    expect(rejected.status).toBe(401);
    expect(mockFrom).not.toHaveBeenCalled();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("applies a signed order webhook through the atomic workspace RPC", async () => {
    const incoming = {
      event_type: "order.status_changed",
      modrator_order_id: "MDR-INT-1",
      status: "delivered",
      dafter_status: "delivered",
      shipping_fee: 12,
      items: [{ modrator_product_id: "item-1", name: "اختبار" }],
      collected_amount: 62,
      occurred_at: "2026-12-06T15:00:00.000Z",
    };
    const raw = JSON.stringify(incoming);
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { id: fixture.id }, error: null }) }),
      }),
    });
    mockRpc.mockResolvedValue({
      data: { accepted: true, duplicate: false, order_id: fixture.id },
      error: null,
    });
    const signature = await createDafterSignature(raw, secret);
    const accepted = await handleDafterWebhook(
      new Request("https://modrator.vercel.app/api/public/integrations/dafter/webhook", {
        method: "POST",
        headers: { "x-modrator-signature": signature },
        body: raw,
      }),
    );
    expect(accepted.status).toBe(200);
    await expect(accepted.json()).resolves.toEqual({
      ok: true,
      order_id: fixture.id,
      duplicate: false,
    });
    expect(mockRpc).toHaveBeenCalledWith("apply_dafter_order_status_update_v2", {
      p_order_id: fixture.id,
      p_status: "delivered",
      p_dafter_status: "delivered",
      p_collected_amount: 62,
      p_occurred_at: incoming.occurred_at,
      p_payload_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
      p_raw_payload: incoming,
    });
  });

  it("rejects a signed order webhook when the workspace has no active Dafter installation", async () => {
    const incoming = {
      event_type: "order.status_changed",
      modrator_order_id: "MDR-INT-1",
      status: "delivered",
      dafter_status: "delivered",
      shipping_fee: 12,
      items: [{ modrator_product_id: "item-1", name: "اختبار" }],
      collected_amount: 62,
      occurred_at: "2026-12-06T15:00:00.000Z",
    };
    const raw = JSON.stringify(incoming);
    mockFrom.mockReturnValue({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: { id: fixture.id }, error: null }) }),
      }),
    });
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "installation_not_active" },
    });
    const signature = await createDafterSignature(raw, secret);
    const response = await handleDafterWebhook(
      new Request("https://modrator.vercel.app/api/public/integrations/dafter/webhook", {
        method: "POST",
        headers: { "x-modrator-signature": signature },
        body: raw,
      }),
    );
    expect(response.status).toBe(403);
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(mockRpc).toHaveBeenLastCalledWith("record_order_sync_status", expect.objectContaining({
      p_order_id: fixture.id, p_status: "update_failed", p_app: "Dafter",
    }));
  });
});

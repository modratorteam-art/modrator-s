import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { processDafterOutboxBatch } from "@/lib/dafter-sync.server";
import { handleDafterWebhook } from "@/routes/api/public/integrations/dafter/webhook";
import { createDafterSignature, verifyDafterSignature } from "./signature";
const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from, rpc } }));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: async () => "fixture-token" }));
vi.mock("@/lib/maintenance.server", () => ({ runEventMaintenance: async () => ({}) }));
vi.mock("@/lib/dafter-config.server", () => ({ DAFTER_DEFAULT_ORIGIN: "https://dafter.example", getConfiguredDafterWebhookSecret: async () => "fixture-signature-material-0123456789012345" }));
vi.mock("@/lib/dafter-zone-resolver.server", () => ({ resolveDafterOrderZone: async () => "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" }));
const secret = "fixture-signature-material-0123456789012345";
const orderId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const installationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const otherInstallationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let currentOrder: Record<string, unknown>;
let queue: Record<string, unknown> & { attempts: number; status: string };
let backoff: number;
let writes: number;
let active: boolean;
let regionMapped: boolean;
let seen: Set<string>;
let syncWrites: Array<Record<string, unknown>>;
async function incoming(installation?: string, overrides: Record<string, unknown> = {}) {
  const body = JSON.stringify({ event_type: "order.status_changed", modrator_order_id: orderId,
    status: "delivered", dafter_status: "delivered", shipping_fee: 10, items: [{ modrator_product_id: "item", name: "منتج" }], collected_amount: 60, occurred_at: "2026-12-10T20:00:00Z", ...overrides });
  return new Request("https://example.test/api/public/integrations/dafter/webhook", { method: "POST", body,
    headers: { "x-modrator-signature": await createDafterSignature(body, secret),
      ...(installation === undefined ? {} : { "x-dafter-installation-id": installation }) } });
}
beforeEach(() => {
  backoff = 0; writes = 0; active = true; regionMapped = false; seen = new Set(); syncWrites = [];
  currentOrder = { id: orderId, workspace_id: "workspace-1", status: "pending", status_source: "manual",
    delivery_zone_id: null, total: 60, subtotal: 50, shipping_amount: 10, recipient_name: "عميل اختبار",
    phone: null, shipping_city: null, shipping_address: null,
    order_items: [{ id: "line", item_id: "item", variant_id: null, quantity: 2, unit_price: 25, unit_cost: 10 }] };
  queue = { id: "event", workspace_id: "workspace-1", order_id: orderId, event_type: "order.created", attempts: 0, status: "pending", installation_id: installationId, idempotency_key: "fixture-event-key", created_at: "2026-12-10T19:00:00Z", payload: { snapshot_version: 1, installation_id: installationId, order: structuredClone(currentOrder), merchant: { workspace_id: "workspace-1", store_name: "Store", contact_phone: null } } };
  from.mockImplementation((table: string) => {
    const filters: Record<string, unknown> = {};
    const builder = {
      select: () => builder, update: (patch: Record<string, unknown>) => { if (table === "dafter_outbox_events" && patch["payload"]) queue["payload"] = patch["payload"]; return builder; },
      eq: (column: string, value: unknown) => { filters[column] = value; return builder; },
      maybeSingle: async () => {
        let data: unknown = null;
        if (table === "orders") data = currentOrder;
        if (table === "workspaces") data = { id: "workspace-1", name: "Store", owner_id: "owner" };
        if (table === "oauth_connections") data = { status: "connected", scopes: ["orders:write"] };
        if (table === "shipping_regions" && regionMapped) data = { dafter_delivery_zone_id: installationId };
        if (table === "dafter_delivery_zones") data = { id: "zone-row", governorate_id: "gov-row" };
        if (table === "dafter_governorates") data = { is_active: true };
        if (table === "dafter_workspace_installations" && active &&
          (!filters["id"] || filters["id"] === installationId) && filters["workspace_id"] === "workspace-1") data = { id: installationId, user_id: "admin-user" };
        return { data, error: null };
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve),
    };
    return builder;
  });
  rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
    if (name === "has_workspace_role") return { data: true, error: null };
    if (name === "record_order_sync_status") { syncWrites.push(args); return { data: null, error: null }; }
    if (name === "claim_dafter_outbox_batch_v2") { queue.attempts++; return { data: [{ ...queue }], error: null }; }
    if (name === "settle_dafter_outbox_event_v2") {
      queue.status = String(args["p_status"]); backoff = Number(args["p_backoff_seconds"]);
      return { data: true, error: null };
    }
    if (!active) return { data: null, error: { code: "42501" } };
    const hash = String(args["p_payload_hash"]);
    const duplicate = seen.has(hash);
    if (!duplicate) { seen.add(hash); writes++; currentOrder["status"] = args["p_status"]; currentOrder["collected_amount"] = args["p_collected_amount"]; currentOrder["status_source"] = "dafter"; }
    return { data: { duplicate }, error: null };
  });
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (!await verifyDafterSignature(String(init?.body), headers.get("x-modrator-signature"), secret)) throw new Error("invalid mock signature");
    return Response.json({ received: true });
  }));
});
afterEach(() => vi.unstubAllGlobals());
describe("Dafter complete mocked lifecycle", () => {
  it("sends a signed order then reads back delivered status and collection after a signed callback", async () => {
    expect(await processDafterOutboxBatch({ from, rpc })).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(queue.status).toBe("sent");
    expect(syncWrites).toContainEqual(expect.objectContaining({ p_status: "send_succeeded" }));
    const callback = await handleDafterWebhook(await incoming());
    expect(callback.status).toBe(200);
    expect(currentOrder).toMatchObject({ status: "delivered", collected_amount: 60, status_source: "dafter" });
  });
  it("records update_failed for a signed payload missing the required product name", async () => {
    const body = JSON.stringify({ event_type: "order.status_changed", modrator_order_id: orderId,
      status: "delivered", dafter_status: "delivered", shipping_fee: 10,
      items: [{ modrator_product_id: "item" }], collected_amount: null, occurred_at: null });
    const response = await handleDafterWebhook(new Request("https://example.test/api/public/integrations/dafter/webhook", {
      method: "POST", body, headers: { "x-modrator-signature": await createDafterSignature(body, secret),
        "x-dafter-installation-id": installationId },
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ missing_fields: ["items[0].name"] });
    expect(syncWrites).toContainEqual(expect.objectContaining({ p_order_id: orderId, p_status: "update_failed", p_app: "Dafter" }));
  });

  it("returns the missing shipping field for a signed callback without fee confirmation", async () => {
    const response = await handleDafterWebhook(await incoming(undefined, { shipping_fee: undefined }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ missing_fields: ["shipping_fee"] });
  });

  it("accepts a signed callback confirming shipping is not charged", async () => {
    const response = await handleDafterWebhook(await incoming(undefined, { shipping_fee: null, shipping_cost_confirmed: false }));
    expect(response.status).toBe(200);
  });

  it("deduplicates a repeated signed callback without writing twice", async () => {
    await handleDafterWebhook(await incoming());
    const repeated = await handleDafterWebhook(await incoming());
    expect(await repeated.json()).toMatchObject({ duplicate: true });
    expect(writes).toBe(1);
  });
  it("accepts a matching optional installation identity", async () => {
    expect((await handleDafterWebhook(await incoming(installationId))).status).toBe(200);
    expect(writes).toBe(1);
  });
  it("rejects a different installation without applying a signed update", async () => {
    expect((await handleDafterWebhook(await incoming(otherInstallationId))).status).toBe(403);
    expect(writes).toBe(0);
  });
  it("rejects a malformed installation identifier", async () => {
    expect((await handleDafterWebhook(await incoming("invalid"))).status).toBe(400);
    expect(writes).toBe(0);
  });
  it("rejects an inactive binding even without the optional header", async () => {
    active = false;
    expect((await handleDafterWebhook(await incoming())).status).toBe(403);
    expect(writes).toBe(0);
  });
  it("retries an HTTP 500 with 30 then 60 second backoff and recovers on 200", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("failure", { status: 500 }))
      .mockResolvedValueOnce(new Response("failure", { status: 500 }));
    await processDafterOutboxBatch({ from, rpc }); expect(queue.status).toBe("failed"); expect(backoff).toBe(30);
    await processDafterOutboxBatch({ from, rpc }); expect(backoff).toBe(60);
    await processDafterOutboxBatch({ from, rpc }); expect(queue.status).toBe("sent"); expect(queue.attempts).toBe(3);
  });
  it.each([new TypeError("network unavailable"), new DOMException("timeout", "TimeoutError")])("settles a network/timeout failure for retry", async (error) => {
    vi.mocked(fetch).mockRejectedValueOnce(error);
    expect((await processDafterOutboxBatch({ from, rpc })).failed).toBe(1);
    expect(queue.status).toBe("failed"); expect(backoff).toBe(30);
    expect(syncWrites).toContainEqual(expect.objectContaining({ p_status: "send_failed" }));
  });
  it("auto-resolves a Dafter UUID rather than leaking the local region UUID", async () => {
    currentOrder["delivery_zone_id"] = "local-region";
    expect((await processDafterOutboxBatch({ from, rpc })).sent).toBe(1);
    const call = vi.mocked(fetch).mock.calls[0];
    expect(JSON.parse(String(call?.[1]?.body)).delivery_zone_id).toBe(installationId);
  });
  it("prevents resending an inbound-origin order", async () => {
    await handleDafterWebhook(await incoming());
    queue["payload"] = { snapshot_version: 1, installation_id: installationId, order: structuredClone(currentOrder), merchant: { workspace_id: "workspace-1", store_name: "Store", contact_phone: null } };
    expect((await processDafterOutboxBatch({ from, rpc })).sent).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a tampered payload before database access", async () => {
    const signed = await incoming();
    const body = (await signed.text()).replace('"collected_amount":60', '"collected_amount":600');
    from.mockClear(); rpc.mockClear();
    expect((await handleDafterWebhook(new Request(signed.url, { method: "POST", headers: signed.headers, body }))).status).toBe(401);
    expect(from).not.toHaveBeenCalled(); expect(rpc).not.toHaveBeenCalled();
  });
});

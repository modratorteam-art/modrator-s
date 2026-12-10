import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAFTER_OUTBOUND_URL, processDafterOutboxBatch } from "@/lib/dafter-sync.server";

const { mockFrom, mockRpc, mockToken, mockSecret } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockToken: vi.fn(async () => "mocked-access-token"),
  mockSecret: vi.fn(async () => "0123456789abcdef".repeat(4)),
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom, rpc: mockRpc },
}));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: mockToken }));
vi.mock("@/lib/dafter-config.server", () => ({ getOrGenerateDafterWebhookSecret: mockSecret }));

const order = {
  id: "order-1",
  reference: "MDR-1",
  delivery_zone_id: null,
  total: 60,
  subtotal: 50,
  shipping_amount: 10,
  recipient_name: "Test Customer",
  phone: "01000000000",
  shipping_address: "Test street",
  shipping_city: "Cairo",
  status: "pending",
  status_source: "automatic",
  workspace_id: "workspace-1",
  customer_id: null,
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
  customers: null,
};
const event = {
  id: "event-1",
  workspace_id: "workspace-1",
  order_id: "order-1",
  event_type: "order.created",
  attempts: 3,
};
const workspace = {
  id: "workspace-1",
  name: "Store",
  owner_id: "user-1",
  dafter_merchant_name: null,
  dafter_merchant_phone: null,
};

function setFromDefaults(
  options: {
    order?: unknown;
    workspace?: unknown;
    installation?: unknown;
    connection?: unknown;
    errors?: Record<string, unknown>;
  } = {},
) {
  mockFrom.mockImplementation((table: string) => {
    const dataByTable: Record<string, unknown> = {
      orders: options.order === undefined ? order : options.order,
      workspaces: options.workspace === undefined ? workspace : options.workspace,
      dafter_workspace_installations:
        options.installation === undefined ? { id: "installation-1" } : options.installation,
      oauth_connections:
        options.connection === undefined ? { status: "connected", scopes: [] } : options.connection,
    };
    const result = { data: dataByTable[table] ?? null, error: options.errors?.[table] ?? null };
    // The mock models Supabase's dynamically chained query builder.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const builder: any = {
      select: () => builder,
      update: () => builder,
      eq: () => builder,
      maybeSingle: async () => result,
      then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
        Promise.resolve({ error: options.errors?.[table] ?? null }).then(resolve, reject),
    };
    return builder;
  });
}

function setClaimed(eventValue: unknown = event) {
  mockRpc.mockImplementation(async (name: string) => {
    if (name === "claim_dafter_outbox_batch_v2") return { data: eventValue, error: null };
    return { data: true, error: null };
  });
}

function settleCall() {
  return mockRpc.mock.calls.find(([name]) => name === "settle_dafter_outbox_event_v2");
}

describe("Dafter outbox worker", () => {
  beforeEach(() => {
    mockFrom.mockReset();
    mockRpc.mockReset();
    mockToken.mockReset().mockResolvedValue("mocked-access-token");
    mockSecret.mockReset().mockResolvedValue("0123456789abcdef".repeat(4));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response('{"received":true}', { status: 200 })),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it("claims a bounded batch and does no work when the queue is empty", async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    await expect(processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 500)).resolves.toEqual({
      claimed: 0,
      sent: 0,
      failed: 0,
    });
    expect(mockRpc).toHaveBeenCalledWith("claim_dafter_outbox_batch_v2", {
      p_limit: 100,
      p_lock_seconds: 3600,
    });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("fails closed when the atomic claim RPC returns an error", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10)).rejects.toThrow(
      "تعذر حجز أحداث Dafter",
    );
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("settles an inbound-origin event without sending it back to Dafter", async () => {
    setFromDefaults({ order: { ...order, status_source: "dafter" } });
    setClaimed([event]);
    await expect(processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10)).resolves.toEqual({
      claimed: 1,
      sent: 1,
      failed: 0,
    });
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
    expect(settleCall()?.[1]).toMatchObject({ p_status: "sent", p_response_status: null });
  });

  it("records unsupported event types as failed with exponential backoff", async () => {
    setFromDefaults();
    setClaimed([{ ...event, event_type: "unsupported.event" }]);
    const result = await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(result).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(settleCall()?.[1]).toMatchObject({ p_status: "failed", p_backoff_seconds: 120 });
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("does not process an order outside the event workspace", async () => {
    setFromDefaults({ order: { ...order, workspace_id: "other-workspace" } });
    setClaimed([event]);
    await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(mockFrom).toHaveBeenCalledWith("orders");
    expect(settleCall()?.[1]).toMatchObject({ p_status: "failed" });
    expect(mockToken).not.toHaveBeenCalled();
  });

  it("fails an event when its order cannot be loaded", async () => {
    setFromDefaults({ order: null });
    setClaimed([event]);
    const result = await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(result.failed).toBe(1);
    expect(settleCall()?.[1]).toMatchObject({ p_event_id: event.id, p_status: "failed" });
  });

  it("fails an event when the workspace owner is missing", async () => {
    setFromDefaults({ workspace: { ...workspace, owner_id: null } });
    setClaimed([event]);
    await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(settleCall()?.[1]).toMatchObject({ p_status: "failed" });
    expect(mockToken).not.toHaveBeenCalled();
  });

  it("does not use a different user's active Dafter installation", async () => {
    setFromDefaults({ installation: null });
    setClaimed([event]);
    await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(settleCall()?.[1]).toMatchObject({ p_status: "failed" });
    expect(mockToken).not.toHaveBeenCalled();
  });

  it("requires the workspace owner's connected Dafter OAuth account", async () => {
    setFromDefaults({ connection: { status: "revoked", scopes: [] } });
    setClaimed([event]);
    await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(settleCall()?.[1]).toMatchObject({ p_status: "failed" });
    expect(mockToken).not.toHaveBeenCalled();
  });

  it("retries an HTTP 503 response and preserves its response status", async () => {
    setFromDefaults();
    setClaimed([event]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("temporary failure", { status: 503 })),
    );
    const result = await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(result).toEqual({ claimed: 1, sent: 0, failed: 1 });
    expect(settleCall()?.[1]).toMatchObject({
      p_status: "failed",
      p_response_status: 503,
      p_backoff_seconds: 120,
    });
  });

  it("sends a valid order with the owner token and settles successful delivery", async () => {
    setFromDefaults();
    setClaimed([event]);
    const fetchMock = vi.mocked(fetch);
    const result = await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(result).toEqual({ claimed: 1, sent: 1, failed: 0 });
    expect(mockToken).toHaveBeenCalledWith(workspace.owner_id);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(DAFTER_OUTBOUND_URL);
    expect(settleCall()?.[1]).toMatchObject({ p_status: "sent", p_response_status: 200 });
  });

  it("settles a token-loading failure for retry without logging secret values", async () => {
    setFromDefaults();
    setClaimed([event]);
    mockToken.mockRejectedValue(new Error("token refresh unavailable"));
    await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(settleCall()?.[1]).toMatchObject({
      p_status: "failed",
      p_error: "token refresh unavailable",
      p_response_status: null,
    });
    expect(vi.mocked(fetch)).not.toHaveBeenCalled();
  });

  it("uses the newest order status to convert a pending event into a cancellation", async () => {
    setFromDefaults({ order: { ...order, status: "cancelled" } });
    setClaimed([event]);
    const result = await processDafterOutboxBatch({ rpc: mockRpc, from: mockFrom }, 10);
    expect(result.sent).toBe(1);
    const rawPayload = String(vi.mocked(fetch).mock.calls[0]?.[1]?.body);
    expect(JSON.parse(rawPayload)).toMatchObject({ event: "order.cancelled" });
  });
});

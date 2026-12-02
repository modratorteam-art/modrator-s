import { describe, expect, it, vi } from "vitest";

const workspaceId = "11111111-2222-3333-4444-555555555555";
const otherWorkspaceId = "22222222-3333-4444-5555-666666666666";
const apiKey = `mk_${"a".repeat(30)}`;

const verifyOAuthAccessToken = vi.fn();
vi.mock("./oauth/server.server", () => ({ verifyOAuthAccessToken }));
vi.mock("./api-connect.server", () => ({
  logApi: vi.fn(async () => undefined),
  notifyExternal: vi.fn(async () => undefined),
}));

const settings = {
  workspace_id: workspaceId,
  enabled: true,
  permissions: { orders_read: true, orders_write: false, catalog_read: true, customers_read: false },
};

function makeDb(settingsRow: unknown = settings) {
  const calls: string[] = [];
  const db = {
    calls,
    from(table: string) {
      calls.push(table);
      const state: { filters: Record<string, string> } = { filters: {} };
      const chain: any = {
        select: () => chain,
        eq: (column: string, value: string) => { state.filters[column] = value; return chain; },
        order: () => chain,
        limit: async () => ({ data: table === "orders" ? [{ id: "order-1" }] : [], error: null }),
        maybeSingle: async () => ({ data: table === "api_settings" ? settingsRow : null, error: null }),
      };
      return chain;
    },
  };
  return db;
}

async function handler(request: Request, db: ReturnType<typeof makeDb> = makeDb(), requestedWorkspace = workspaceId) {
  vi.doMock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));
  const { handleApi } = await import("./api-public.server");
  return handleApi(request, requestedWorkspace, "orders");
}

describe("public API authentication", () => {
  it("accepts an active OAuth token with the required orders.read scope", async () => {
    verifyOAuthAccessToken.mockResolvedValueOnce({ active: true, workspaceId, scopes: ["orders.read"], clientId: "client", appId: "dafter", ownerUserId: "user", exp: 1 });
    const db = makeDb();
    const response = await handler(new Request("https://modrator.test/api", { headers: { authorization: "Bearer dft_oat_valid" } }), db);
    expect(response.status).toBe(200);
    expect((await response.json()).data).toHaveLength(1);
  });

  it("rejects OAuth when the required scope is absent", async () => {
    verifyOAuthAccessToken.mockResolvedValueOnce({ active: true, workspaceId, scopes: ["products.read"], clientId: "client", appId: "dafter", ownerUserId: "user", exp: 1 });
    const db = makeDb();
    const response = await handler(new Request("https://modrator.test/api", { headers: { authorization: "Bearer dft_oat_no_scope" } }), db);
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe("permission_denied");
    expect(db.calls).not.toContain("orders");
  });

  it("rejects an inactive, expired, or revoked OAuth token", async () => {
    verifyOAuthAccessToken.mockResolvedValueOnce({ active: false });
    const response = await handler(new Request("https://modrator.test/api", { headers: { authorization: "Bearer dft_oat_revoked" } }));
    expect(response.status).toBe(401);
  });

  it("prevents a valid OAuth token from crossing workspaces", async () => {
    verifyOAuthAccessToken.mockResolvedValueOnce({ active: true, workspaceId: otherWorkspaceId, scopes: ["orders.read"], clientId: "client", appId: "dafter", ownerUserId: "user", exp: 1 });
    const response = await handler(new Request("https://modrator.test/api", { headers: { authorization: "Bearer dft_oat_other_workspace" } }));
    expect(response.status).toBe(403);
    expect((await response.json()).error).toBe("workspace_mismatch");
  });

  it("keeps accepting the legacy API key", async () => {
    const db = makeDb();
    const response = await handler(new Request("https://modrator.test/api", { headers: { "x-api-key": apiKey } }), db);
    expect(response.status).toBe(200);
  });
});

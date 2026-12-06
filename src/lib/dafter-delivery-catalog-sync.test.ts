import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncDafterDeliveryCatalogForWorkspace } from "./dafter-delivery-catalog-sync.server";

const { mockOAuthDb, mockAccessToken, mockCatalogUrl, mockRpc } = vi.hoisted(() => ({
  mockOAuthDb: vi.fn(),
  mockAccessToken: vi.fn(async () => "test-access-token"),
  mockCatalogUrl: vi.fn(
    () => new URL("https://dafter.example/api/public/integrations/modrator/delivery-catalog"),
  ),
  mockRpc: vi.fn(),
}));

vi.mock("@/lib/oauth-provider.server", () => ({ oauthDb: mockOAuthDb }));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: mockAccessToken }));
vi.mock("@/lib/dafter-config.server", () => ({ getDafterDeliveryCatalogUrl: mockCatalogUrl }));

const workspaceId = "66666666-6666-4666-8666-666666666666";
const userId = "77777777-7777-4777-8777-777777777777";
const installationId = "44444444-4444-4444-8444-444444444444";
const governorateId = "11111111-1111-4111-8111-111111111111";

function makePage(offset: number, nextOffset: number | null, deliveryZoneId: string) {
  const zone = {
    delivery_zone_id: deliveryZoneId,
    name: `منطقة ${offset}`,
    governorate_id: governorateId,
    is_active: true,
    version: "9007199254740993",
    updated_at: "2026-12-06T18:00:00.000Z",
    governorate: {
      governorate_id: governorateId,
      name: "القاهرة",
      is_active: true,
      version: "9007199254740993",
      updated_at: "2026-12-06T18:00:00.000Z",
    },
  };
  return {
    schema_version: 1,
    source: "dafter",
    complete: true,
    governorates: [],
    delivery_zones: [zone],
    total_delivery_zones: nextOffset ?? offset + 1,
    offset,
    limit: 100,
    next_offset: nextOffset,
  };
}

function mockConnection({
  installation = {
    id: installationId,
    status: "pending",
    initial_sync_offset: 0,
    initial_sync_complete: false,
    user_id: userId,
  },
  connection = { status: "connected", scopes: ["delivery_catalog:read"] },
}: {
  installation?: Record<string, unknown> | null;
  connection?: Record<string, unknown> | null;
} = {}) {
  mockOAuthDb.mockResolvedValue({
    from: (table: string) => {
      const data = table === "dafter_workspace_installations" ? installation : connection;
      const builder = {
        select: () => builder,
        eq: () => builder,
        maybeSingle: async () => ({ data, error: null }),
      };
      return builder;
    },
    rpc: mockRpc,
  });
}

function mockFetchPages(pages: Array<{ status?: number; body: unknown }>) {
  const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => {
    const next = pages.shift();
    if (!next) throw new Error("unexpected fetch");
    return new Response(JSON.stringify(next.body), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("Dafter initial delivery catalog sync", () => {
  beforeEach(() => {
    mockOAuthDb.mockReset();
    mockAccessToken.mockClear();
    mockCatalogUrl.mockClear();
    mockRpc.mockReset();
    mockConnection();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("applies sequential pages atomically and completes the persisted cursor", async () => {
    mockRpc
      .mockResolvedValueOnce({ data: { complete: false, next_offset: 1 }, error: null })
      .mockResolvedValueOnce({ data: { complete: true, next_offset: null }, error: null });
    const fetchMock = mockFetchPages([
      { body: makePage(0, 1, "22222222-2222-4222-8222-222222222222") },
      { body: makePage(1, null, "33333333-3333-4333-8333-333333333333") },
    ]);

    await expect(syncDafterDeliveryCatalogForWorkspace(workspaceId, userId)).resolves.toEqual({
      complete: true,
      pagesApplied: 2,
      nextOffset: null,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("offset=0");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("offset=1");
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get("Authorization")).toBe(
      "Bearer test-access-token",
    );
    expect(mockRpc).toHaveBeenNthCalledWith(
      1,
      "apply_dafter_delivery_catalog_snapshot_page",
      expect.objectContaining({
        p_workspace_id: workspaceId,
        p_installation_id: installationId,
        p_offset: 0,
        p_next_offset: 1,
      }),
    );
    expect(mockRpc).toHaveBeenNthCalledWith(
      2,
      "apply_dafter_delivery_catalog_snapshot_page",
      expect.objectContaining({
        p_offset: 1,
        p_next_offset: null,
      }),
    );
  });

  it("resumes from the stored offset and stops before applying an incomplete-mapping response", async () => {
    mockConnection({
      installation: {
        id: installationId,
        status: "active",
        initial_sync_offset: 5,
        initial_sync_complete: false,
        user_id: userId,
      },
    });
    mockRpc.mockResolvedValueOnce({ data: { complete: true, next_offset: null }, error: null });
    const fetchMock = mockFetchPages([
      { body: makePage(5, null, "33333333-3333-4333-8333-333333333333") },
    ]);
    await expect(syncDafterDeliveryCatalogForWorkspace(workspaceId, userId)).resolves.toMatchObject(
      {
        complete: true,
        pagesApplied: 1,
      },
    );
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("offset=5");

    mockRpc.mockReset();
    const incomplete = mockFetchPages([
      { status: 409, body: { code: "governorate_mapping_incomplete" } },
    ]);
    await expect(syncDafterDeliveryCatalogForWorkspace(workspaceId, userId)).rejects.toThrow(
      "المزامنة",
    );
    expect(incomplete).toHaveBeenCalledOnce();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

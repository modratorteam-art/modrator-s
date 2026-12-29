import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  row: null as {
    id: string;
    workspace_id: string;
    image_url: string | null;
    image_urls: string[];
    updated_at: string;
  } | null,
  rowError: null as Error | null,
  file: null as Blob | null,
  downloadError: null as Error | null,
}));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: state.row, error: state.rowError }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        download: async () => ({ data: state.file, error: state.downloadError }),
      }),
    },
  },
}));

import { handleCatalogImage } from "./$itemId";

const itemId = "11111111-1111-4111-8111-111111111111";
const workspaceId = "22222222-2222-4222-8222-222222222222";
const request = new Request("https://modrator.example/api/public/catalog-image/" + itemId);

beforeEach(() => {
  state.row = {
    id: itemId,
    workspace_id: workspaceId,
    image_url: `${workspaceId}/catalog/cover.png`,
    image_urls: [`${workspaceId}/catalog/cover.png`],
    updated_at: "2026-12-29T20:00:00.000Z",
  };
  state.rowError = null;
  state.file = new Blob(["png-data"], { type: "image/png" });
  state.downloadError = null;
});

describe("GET /api/public/catalog-image/$itemId", () => {
  it("rejects an invalid UUID", async () => {
    const response = await handleCatalogImage(request, "not-a-uuid");
    expect(response.status).toBe(400);
  });

  it("returns 404 when the product does not exist or has no image", async () => {
    state.row = null;
    expect((await handleCatalogImage(request, itemId)).status).toBe(404);

    state.row = { ...state.row!, image_url: null, image_urls: [] };
    expect((await handleCatalogImage(request, itemId)).status).toBe(404);
  });

  it("redirects external image URLs", async () => {
    state.row = { ...state.row!, image_url: "https://cdn.example/cover.jpg", image_urls: [] };
    const response = await handleCatalogImage(request, itemId);
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://cdn.example/cover.jpg");
  });

  it("serves an owned private image without exposing its storage path", async () => {
    const response = await handleCatalogImage(request, itemId);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=3600, stale-while-revalidate=86400",
    );
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const body = await response.blob();
    expect(body.type).toBe("image/png");
    expect(body.size).toBeGreaterThan(0);
  });
});

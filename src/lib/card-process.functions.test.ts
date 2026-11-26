import { beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { CARD_PROCESSING_STAGES, CARD_ARCHITECTURE_VERSION } from "@/core/cards/architecture";

const mock = vi.hoisted(() => ({ from: vi.fn(), middleware: vi.fn(), response: { data: [] as unknown[], error: null as { message: string } | null } }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: "authenticated" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({ middleware: (m: unknown) => {
    mock.middleware(m);
    return { inputValidator: (schema: { parse: (v: unknown) => unknown }) => ({
      handler: (handler: (v: unknown) => Promise<unknown>) => ({ data }: { data: unknown }) =>
        handler({ data: schema.parse(data), context: { supabase: { from: mock.from } } }),
    }) };
  } }),
}));
import { getCardProcessingArchitecture } from "./card-process.functions";
import { cardArchitectureQuery } from "./card-process";

describe("card architecture read and prompt cache", () => {
  beforeEach(() => { mock.from.mockReset(); mock.response = { data: [], error: null }; });
  it.each(["ecommerce", "services"] as const)("reads saved prompts verbatim scoped to workspace and %s", async (system) => {
    const eq = vi.fn();
    const query = { select: vi.fn().mockReturnThis(), eq, then: (resolve: (r: typeof mock.response) => unknown) => Promise.resolve(mock.response).then(resolve) };
    eq.mockReturnValue(query); mock.from.mockReturnValue(query);
    mock.response.data = [{ stage: 2, prompt: "  تعليمات صاحب المتجر\n", updated_at: "2026-11-26" }];
    const result = await getCardProcessingArchitecture({ data: { workspaceId: "11111111-1111-4111-8111-111111111111", system } });
    expect(mock.middleware).toHaveBeenCalledWith(["authenticated"]);
    expect(mock.from).toHaveBeenCalledWith("card_processing_prompts");
    expect(eq.mock.calls).toEqual([["workspace_id", "11111111-1111-4111-8111-111111111111"], ["system", system]]);
    expect(result).toMatchObject({ version: CARD_ARCHITECTURE_VERSION, stages: CARD_PROCESSING_STAGES, prompts: mock.response.data });
  });
  it("surfaces read errors instead of displaying unsaved defaults", async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), then: (resolve: (r: typeof mock.response) => unknown) => Promise.resolve(mock.response).then(resolve) };
    mock.from.mockReturnValue(query); mock.response.error = { message: "read failed" };
    await expect(getCardProcessingArchitecture({ data: { workspaceId: "11111111-1111-4111-8111-111111111111", system: "services" } })).rejects.toThrow("read failed");
  });
  it("architecture prompt invalidation stays scoped to the current workspace", async () => {
    const scope = { workspaceId: "11111111-1111-4111-8111-111111111111", system: "ecommerce" as const, userId: "owner", role: "owner" };
    const q = cardArchitectureQuery(scope);
    const other = cardArchitectureQuery({ ...scope, workspaceId: "22222222-2222-4222-8222-222222222222" });
    const client = new QueryClient();
    const result: Awaited<ReturnType<typeof getCardProcessingArchitecture>> = { version: CARD_ARCHITECTURE_VERSION, fetchedAt: "2026-11-26T00:00:00Z", stages: CARD_PROCESSING_STAGES, prompts: [] };
    client.setQueryData(q.queryKey, result);
    client.setQueryData(other.queryKey, result);
    await client.invalidateQueries({ queryKey: q.queryKey });
    expect(client.getQueryState(q.queryKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other.queryKey)?.isInvalidated).toBe(false);
    client.clear();
  });
});
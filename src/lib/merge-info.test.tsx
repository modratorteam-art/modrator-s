import { describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useUpdateMergeInfo } from "./merge-info";

const db = vi.hoisted(() => {
  const single = vi.fn(async () => ({ data: { id: "entry" }, error: null as { code: string; message: string } | null }));
  const select = vi.fn(() => ({ single }));
  const eq = vi.fn();
  eq.mockImplementation(() => ({ eq, select }));
  const update = vi.fn(() => ({ eq }));
  return { single, select, eq, update, from: vi.fn(() => ({ update })) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: db.from } }));

const scope = { workspaceId: "workspace", userId: "owner", system: "ecommerce", role: "owner" } as const;
function show() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const result = renderHook(() => useUpdateMergeInfo(scope), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  return { ...result, invalidate };
}

describe("execution report scoped patch persistence", () => {
  it("writes only the selected field and invalidates the scoped report for read-back", async () => {
    vi.clearAllMocks();
    const { result, invalidate } = show();
    await act(async () => { await result.current.mutateAsync({ id: "entry", patch: { info_value: "75 جنيه" } }); });
    expect(db.update).toHaveBeenCalledExactlyOnceWith({ info_value: "75 جنيه" });
    expect(db.eq.mock.calls).toEqual([["id", "entry"], ["workspace_id", "workspace"], ["system", "ecommerce"]]);
    expect(db.single).toHaveBeenCalledOnce();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["merge-info", "workspace", "ecommerce"] });
  });

  it("does not silently replace an explicitly edited subsection identifier", async () => {
    vi.clearAllMocks();
    const { result } = show();
    await act(async () => { await result.current.mutateAsync({ id: "entry", patch: { subsection_id: "new-subsection" } }); });
    expect(db.update).toHaveBeenCalledExactlyOnceWith({ subsection_id: "new-subsection" });
  });

  it("rejects missing or forbidden rows instead of reporting a successful save", async () => {
    db.single.mockResolvedValueOnce({ data: { id: "entry" }, error: { code: "PGRST116", message: "not found" } });
    const { result, invalidate } = show();
    await act(async () => { await expect(result.current.mutateAsync({ id: "missing", patch: { attachments: [] } })).rejects.toThrow("not found"); });
    expect(invalidate).not.toHaveBeenCalled();
  });
});
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      middleware: () => builder,
      inputValidator: () => builder,
      handler: (fn: unknown) => fn,
    };
    return builder;
  },
}));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
const { dispatch, maintenance, retryPending, processBatch } = vi.hoisted(() => ({
  dispatch: vi.fn(),
  maintenance: vi.fn(),
  retryPending: vi.fn(),
  processBatch: vi.fn(),
}));
vi.mock("./dafter-sync.server", () => ({
  dispatchOrderToDafter: dispatch,
  processDafterOutboxBatch: processBatch,
}));
vi.mock("./maintenance.server", () => ({ runEventMaintenance: maintenance }));
vi.mock("./dafter-audit.server", () => ({
  assertWorkspaceAdmin: vi.fn(),
  listInbound: vi.fn(),
  listOutbox: vi.fn(),
  retryAllPendingDafterEvents: retryPending,
  retryOutboxEvent: vi.fn(),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
import { syncOrderWithDafter } from "./dafter-sync.functions";
import { retryAllDafterOutboxEvents } from "./dafter-audit.functions";

const handler = syncOrderWithDafter as unknown as (input: {
  data: { workspaceId: string; orderId: string };
  context: { supabase: unknown; userId: string };
}) => Promise<unknown>;
const retryAllHandler = retryAllDafterOutboxEvents as unknown as (input: {
  data: { workspaceId: string };
  context: { supabase: unknown; userId: string };
}) => Promise<unknown>;
const from = vi.fn();
const rpc = vi.fn();
const input = {
  data: { workspaceId: "workspace-1", orderId: "order-1" },
  context: { userId: "member-1", supabase: { from, rpc } },
};

beforeEach(() => {
  vi.clearAllMocks();
  rpc.mockResolvedValue({ data: true, error: null });
  const builder = {
    select: () => builder,
    eq: vi.fn(() => builder),
    maybeSingle: async () => ({ data: { id: "order-1", status: "confirmed" }, error: null }),
  };
  from.mockReturnValue(builder);
  maintenance.mockResolvedValue({});
  retryPending.mockResolvedValue(0);
});

it("drains other due events even if the current order is rejected", async () => {
  dispatch.mockRejectedValueOnce(new Error("signature mismatch"));
  await expect(handler(input)).rejects.toThrow("signature mismatch");
  expect(maintenance).toHaveBeenCalledOnce();
});

it("preserves successful sends even if maintenance fails", async () => {
  dispatch.mockResolvedValueOnce({ ok: true });
  maintenance.mockRejectedValueOnce(new Error("maintenance unavailable"));
  await expect(handler(input)).resolves.toEqual({ ok: true });
});

it("does not dispatch or run privileged maintenance for a non-member", async () => {
  rpc.mockResolvedValueOnce({ data: false, error: null });
  await expect(handler(input)).rejects.toThrow("لا تملك صلاحية");
  expect(from).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  expect(maintenance).not.toHaveBeenCalled();
});

it("aggregates retry drain results across cycles and stops when no events are claimed", async () => {
  retryPending.mockResolvedValueOnce(7);
  maintenance.mockResolvedValueOnce({ dafter: { claimed: 25, sent: 24, failed: 1 } });
  processBatch
    .mockResolvedValueOnce({ claimed: 4, sent: 4, failed: 0 })
    .mockResolvedValueOnce({ claimed: 0, sent: 0, failed: 0 });

  await expect(
    retryAllHandler({
      data: { workspaceId: "workspace-1" },
      context: { userId: "admin-1", supabase: {} },
    }),
  ).resolves.toEqual({ requeued: 7, claimed: 29, sent: 28, failed: 1 });
  expect(retryPending).toHaveBeenCalledOnce();
  expect(maintenance).toHaveBeenCalledOnce();
  expect(processBatch).toHaveBeenCalledTimes(2);
});

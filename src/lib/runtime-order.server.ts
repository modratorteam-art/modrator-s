import { actionKey } from "@/core/runtime/guards";
import { emptyOrder, orderStateSchema, type OrderState } from "@/core/runtime/order";

export async function loadRuntimeOrder(db: any, workspaceId: string, conversationId: string) {
  const r = await db.from("runtime_order_drafts").select("draft,revision,order_id").eq("workspace_id", workspaceId).eq("conversation_id", conversationId).maybeSingle();
  if (r.error) throw new Error(r.error.message);
  const state = r.data ? orderStateSchema.parse(r.data.draft) : emptyOrder();
  return { state: r.data?.order_id ? { ...state, active: false, completed: true } : state, revision: r.data?.revision ?? 0, orderId: r.data?.order_id ?? null };
}

export async function saveRuntimeOrder(db: any, a: { workspaceId: string; conversationId: string; versionId?: string; revision: number; state: OrderState; complete: boolean; regionId: string | null }) {
  const key = await actionKey(a.workspaceId, a.conversationId, "create_order", a.state);
  const result = await db.rpc("save_runtime_order", { _ws: a.workspaceId, _conversation: a.conversationId, _version: a.versionId ?? null, _revision: a.revision, _draft: a.state, _complete: a.complete, _region: a.regionId });
  if (result.error) throw new Error(result.error.message);
  const saved = result.data;
  if (saved.order && !saved.reused) {
    // The transactional draft/order pointer is the authoritative idempotency boundary.
    await db.from("architecture_action_executions").insert({ workspace_id: a.workspaceId, conversation_id: a.conversationId, action_type: "create_order", idempotency_key: key, mode: "live", status: "done", result: { orderId: saved.order.id, reference: saved.order.reference } });
    try { const { dispatchPixelEvents } = await import("./pixel.server"); await dispatchPixelEvents(db, { workspaceId: a.workspaceId }); } catch { /* Queued events are retried by maintenance. */ }
    // The order is already committed. Dafter runs independently so an outage cannot block the save.
    void import("./dafter-sync.server")
      .then(({ dispatchOrderToDafter }) => dispatchOrderToDafter(saved.order.id, "order.created"))
      .catch((error) => console.error("Automatic Dafter order sync failed", error instanceof Error ? error.message : String(error)));
  }
  return saved as { draft: OrderState; revision: number; order: { id: string; reference: string; subtotal: number; shipping_amount: number; total: number } | null; reused: boolean };
}
export interface ManageRuntimeOrderInput {
  workspaceId: string;
  conversationId: string;
  action: "edit" | "accept_offer" | "track";
  draft: OrderState;
  patch?: { quantity?: number; name?: string; phone?: string; address?: string };
  regionId?: string | null;
  offerId?: string | null;
}

export async function manageRuntimeOrder(db: any, a: ManageRuntimeOrderInput) {
  const result = await db.rpc("manage_runtime_order", {
    _ws: a.workspaceId,
    _conversation: a.conversationId,
    _action: a.action,
    _draft: a.draft,
    _patch: a.patch ?? {},
    _region: a.regionId ?? null,
    _offer: a.offerId ?? null,
  });
  if (result.error) throw new Error(result.error.message);
  const value = result.data as { status: string; changed: boolean; order: Record<string, unknown>; item: string | null };
  return value;
}

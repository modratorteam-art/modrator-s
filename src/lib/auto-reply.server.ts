// Live automatic reply (server-only): runs the defined-cards pipeline on a real inbound message,
// then sends through the normal outbox + delivery path. Runs only while the workspace has auto-reply enabled.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { autoReplyGate, canStillSend, type ConvStatus } from "@/core/runtime/guards";
import { runDefinedCardsPipeline } from "./defined-cards-pipeline.server";

type DB = SupabaseClient<Database>;
export type AutoReplyResult = {
  status: "skipped" | "duplicate" | "sent" | "not_sent" | "failed";
  reason?: string;
};

export async function autoReply(
  admin: DB,
  a: { conversationId: string; messageId: string; receivedAt: string },
): Promise<AutoReplyResult> {
  const db = admin as any;
  const conv = (
    await db
      .from("conversations")
      .select("id, workspace_id, system, customer_id, status")
      .eq("id", a.conversationId)
      .maybeSingle()
  ).data;
  if (!conv) return { status: "skipped", reason: "المحادثة غير موجودة" };

  const ws = (await db.from("workspaces").select("id, auto_reply_enabled").eq("id", conv.workspace_id).maybeSingle()).data;
  if (!ws || !ws.auto_reply_enabled)
    return { status: "skipped", reason: "تم إيقاف الرد الآلي في هذا المتجر" };

  const msg = (await db.from("messages").select("body, created_at").eq("id", a.messageId).maybeSingle()).data;
  const gate = autoReplyGate({
    hasLiveVersion: true,
    status: conv.status as ConvStatus,
    text: msg?.body ?? "",
    ageMs: Date.now() - new Date(a.receivedAt).getTime(),
  });
  if (!gate.ok) return { status: "skipped", ...(gate.reason ? { reason: gate.reason } : {}) };

  const key = `auto-reply:${a.messageId}`;
  const claim = await db.from("architecture_action_executions").insert({
    workspace_id: conv.workspace_id,
    conversation_id: conv.id,
    action_type: "auto_reply",
    idempotency_key: key,
    mode: "live",
    status: "running",
    result: {},
  });
  if (claim.error)
    return claim.error.code === "23505"
      ? { status: "duplicate" }
      : { status: "failed", reason: claim.error.message };

  const finish = (status: "done" | "failed" | "skipped", result: Record<string, unknown>) =>
    db
      .from("architecture_action_executions")
      .update({ status, result, updated_at: new Date().toISOString() })
      .eq("workspace_id", conv.workspace_id)
      .eq("idempotency_key", key);

  try {
    const { RECENT_MESSAGE_LIMIT } = await import("@/core/runtime/context");
    const history = await db
      .from("messages")
      .select("direction, body, created_at")
      .eq("conversation_id", conv.id)
      .lt("created_at", msg.created_at)
      .order("created_at", { ascending: false })
      .limit(RECENT_MESSAGE_LIMIT);
    if (history.error) throw new Error(history.error.message);
    const recentMessages = (history.data ?? [])
      .reverse()
      .map((m: any) => ({ direction: m.direction, body: m.body ?? "" }));

    const run = await runDefinedCardsPipeline(db, {
      workspaceId: conv.workspace_id,
      conversationId: conv.id,
      messageText: msg.body ?? "",
      recentMessages,
      mode: "live",
      ...(conv.customer_id ? { customerId: conv.customer_id } : {}),
      messageId: a.messageId,
    });
    const summary = {
      outcome: run.outcome,
      intent: run.intent,
      confidence: run.confidence,
      corrected: run.issues.length,
      ms: run.totalMs,
    };

    const now = (await db.from("conversations").select("status").eq("id", conv.id).maybeSingle()).data;
    const newer = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conv.id)
      .in("direction", ["inbound", "outbound"])
      .gt("created_at", msg.created_at);
    const still = canStillSend({ status: now?.status as ConvStatus, newerMessages: newer.count ?? 0 });
    const stillEnabled = (
      await db.from("workspaces").select("id, auto_reply_enabled").eq("id", conv.workspace_id).eq("auto_reply_enabled", true).maybeSingle()
    ).data;
    if (!still.ok || !stillEnabled) {
      const reason = !stillEnabled ? "تم إيقاف الرد الآلي" : still.reason;
      await finish("skipped", { ...summary, reason });
      return { status: "not_sent", ...(reason ? { reason } : {}) };
    }

    const draft = await db
      .from("manual_outbox")
      .insert({
        workspace_id: conv.workspace_id,
        system: conv.system,
        conversation_id: conv.id,
        message_id: a.messageId,
        body: run.reply,
        status: "approved",
        attachments: (run.attachments ?? []) as any,
      })
      .select("id")
      .single();
    if (draft.error) throw new Error(draft.error.message);

    const { deliverDraft } = await import("./channels.server");
    const delivered = await deliverDraft(db, draft.data.id);
    if (run.outcome === "human" || run.outcome === "fallback")
      await db.from("conversations").update({ status: "needs_human" }).eq("id", conv.id);
    await finish("done", { ...summary, outboxId: draft.data.id, delivery: delivered.status });
    return { status: "sent" };
  } catch (e: any) {
    const reason = String(e?.message ?? e).slice(0, 300);
    await finish("failed", { error: reason });
    return { status: "failed", reason };
  }
}

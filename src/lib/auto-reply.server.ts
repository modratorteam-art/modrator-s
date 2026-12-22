// Live automatic reply (server-only): runs the same architecture runtime as the sandbox on a real inbound message,
// then sends through the normal outbox + delivery path. Runs only while the workspace has a live version.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { autoReplyGate, canStillSend, LIVE_STATUS, type ConvStatus } from "@/core/runtime/guards";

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
  const live = (
    await db
      .from("architecture_versions")
      .select("id")
      .eq("workspace_id", conv.workspace_id)
      .eq("status", LIVE_STATUS)
      .limit(1)
      .maybeSingle()
  ).data;
  if (!live) return { status: "skipped", reason: "لا توجد نسخة معتمدة" };
  const msg = (
    await db.from("messages").select("body, created_at").eq("id", a.messageId).maybeSingle()
  ).data;
  const gate = autoReplyGate({
    hasLiveVersion: true,
    status: conv.status as ConvStatus,
    text: msg?.body ?? "",
    ageMs: Date.now() - new Date(a.receivedAt).getTime(),
  });
  if (!gate.ok) return { status: "skipped", ...(gate.reason ? { reason: gate.reason } : {}) };

  // Claim first: one automatic reply per inbound message, even if two workers race.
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
  const finish = async (status: string, result: Record<string, unknown>) => {
    await db
      .from("architecture_action_executions")
      .update({ status, result })
      .eq("workspace_id", conv.workspace_id)
      .eq("idempotency_key", key);
  };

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
    const { runDefinedCardsPipeline } = await import("./defined-cards-pipeline.server");
    const run = await runDefinedCardsPipeline(db, {
      workspaceId: conv.workspace_id,
      conversationId: conv.id,
      messageText: msg.body,
      recentMessages,
      mode: "live",
      ...(conv.customer_id ? { customerId: conv.customer_id } : {}),
      messageId: a.messageId,
      versionId: live.id,
    });
    const summary = {
      versionId: live.id,
      outcome: run.outcome,
      intent: run.intent,
      confidence: run.confidence,
      corrected: run.issues.length,
      ms: run.totalMs,
    };

    const now = (await db.from("conversations").select("status").eq("id", conv.id).maybeSingle())
      .data;
    const newer = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conv.id)
      .in("direction", ["inbound", "outbound"])
      .gt("created_at", msg.created_at);
    const still = canStillSend({
      status: now?.status as ConvStatus,
      newerMessages: newer.count ?? 0,
    });
    const stillLive = (
      await db
        .from("architecture_versions")
        .select("id")
        .eq("id", live.id)
        .eq("status", LIVE_STATUS)
        .maybeSingle()
    ).data;
    if (!still.ok || !stillLive) {
      const reason = !stillLive ? "تم إيقاف الرد الآلي" : still.reason;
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
    const sent = await deliverDraft(admin, draft.data.id);
    // Anything the runtime could not answer itself is handed to the team and never auto-closed.
    if (run.outcome === "human" || run.outcome === "fallback")
      await db.from("conversations").update({ status: "needs_human" }).eq("id", conv.id);
    await finish("done", { ...summary, draftId: draft.data.id, delivery: sent.status });
    return { status: "sent" };
  } catch (e) {
    const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
    await finish("failed", { error: reason });
    return { status: "failed", reason };
  }
}

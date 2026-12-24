// Live automatic reply (server-only): stages each inbound message, batches newer customer
// messages, then sends once through the normal outbox + delivery path.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { autoReplyGate, evaluatePendingReply, type ConvStatus } from "@/core/runtime/guards";
import {
  finalizeDefinedCardsDraft,
  prepareDefinedCardsDraft,
  type PreparedDraftStage,
  type PipelineResult,
} from "./defined-cards-pipeline.server";

type DB = SupabaseClient<Database>;
export type AutoReplyResult = {
  status: "skipped" | "duplicate" | "waiting_draft" | "sent" | "not_sent" | "failed";
  reason?: string;
};

type ExecutionRow = {
  id: string;
  idempotency_key: string;
  result: Record<string, unknown> | null;
};

function isPreparedStage(value: unknown): value is PreparedDraftStage {
  return Boolean(
    value &&
      typeof value === "object" &&
      ((value as { kind?: unknown }).kind === "ready" ||
        (value as { kind?: unknown }).kind === "early"),
  );
}

function resultSummary(run: PipelineResult) {
  return {
    outcome: run.outcome,
    intent: run.intent,
    confidence: run.confidence,
    corrected: run.issues.length,
    ms: run.totalMs,
  };
}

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
  const claim = await db.from("auto_reply_executions").insert({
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

  const finish = (
    status: "done" | "failed" | "skipped" | "waiting_draft",
    result: Record<string, unknown>,
  ) =>
    db
      .from("auto_reply_executions")
      .update({ status, result, updated_at: new Date().toISOString() })
      .eq("workspace_id", conv.workspace_id)
      .eq("idempotency_key", key);

  const claimedRows: ExecutionRow[] = [];
  const releaseClaimed = async (
    targetStatus: "skipped" | "failed",
    extra: Record<string, unknown>,
  ) => {
    for (const row of claimedRows) {
      await db
        .from("auto_reply_executions")
        .update({
          status: targetStatus,
          result: { ...(row.result ?? {}), ...extra },
          updated_at: new Date().toISOString(),
        })
        .eq("id", row.id)
        .eq("status", "merging");
    }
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

    const stage = await prepareDefinedCardsDraft(db, {
      workspaceId: conv.workspace_id,
      conversationId: conv.id,
      messageText: msg.body ?? "",
      recentMessages,
      mode: "live",
      ...(conv.customer_id ? { customerId: conv.customer_id } : {}),
      messageId: a.messageId,
      messageCreatedAt: msg.created_at,
    });
    const summary = {
      outcome: stage.earlyResult?.outcome ?? "reply",
      intent: stage.intent,
      confidence: stage.confidence,
      corrected: stage.issues.length,
      ms: Date.now() - stage.startedAt,
    };

    const countNewer = async (direction: "inbound" | "outbound") => {
      const result = await db
        .from("messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", conv.id)
        .eq("direction", direction)
        .gt("created_at", msg.created_at);
      if (result.error) throw new Error(result.error.message);
      return result.count ?? 0;
    };
    const [nowResult, stillEnabled, newerStaff, newerCustomer] = await Promise.all([
      db.from("conversations").select("status").eq("id", conv.id).maybeSingle(),
      db.from("workspaces").select("id, auto_reply_enabled").eq("id", conv.workspace_id).eq("auto_reply_enabled", true).maybeSingle(),
      countNewer("outbound"),
      countNewer("inbound"),
    ]);
    if (nowResult.error) throw new Error(nowResult.error.message);
    const pendingDecision = evaluatePendingReply({
      status: nowResult.data?.status as ConvStatus,
      autoReplyEnabled: Boolean(stillEnabled.data?.auto_reply_enabled),
      newerStaffMessages: newerStaff,
      newerCustomerMessages: newerCustomer,
    });
    if (pendingDecision.action === "cancel") {
      await finish("skipped", {
        ...summary,
        ...(pendingDecision.reason ? { reason: pendingDecision.reason } : {}),
      });
      return {
        status: "not_sent",
        ...(pendingDecision.reason ? { reason: pendingDecision.reason } : {}),
      };
    }
    if (pendingDecision.action === "wait_merge") {
      const reason = pendingDecision.reason;
      await finish("waiting_draft", {
        ...summary,
        stage,
        messageCreatedAt: msg.created_at,
        ...(reason ? { reason } : {}),
      });
      return { status: "waiting_draft", ...(reason ? { reason } : {}) };
    }

    const waiting = await db
      .from("auto_reply_executions")
      .select("id, idempotency_key, result, created_at")
      .eq("workspace_id", conv.workspace_id)
      .eq("conversation_id", conv.id)
      .eq("action_type", "auto_reply")
      .eq("status", "waiting_draft")
      .neq("idempotency_key", key)
      .order("created_at", { ascending: true });
    if (waiting.error) throw new Error(waiting.error.message);

    for (const row of (waiting.data ?? []) as ExecutionRow[]) {
      const reserved = await db
        .from("auto_reply_executions")
        .update({ status: "merging", updated_at: new Date().toISOString() })
        .eq("id", row.id)
        .eq("status", "waiting_draft")
        .select("id, idempotency_key, result");
      if (reserved.error) throw new Error(reserved.error.message);
      const claimed = (reserved.data ?? []) as ExecutionRow[];
      claimedRows.push(...claimed);
    }

    const claimedStages = claimedRows.map((row) => {
      const priorStage = row.result?.["stage"];
      if (!isPreparedStage(priorStage)) throw new Error("waiting_draft_stage_unavailable");
      return priorStage;
    });
    const allStages = [...claimedStages, stage];
    const run = await finalizeDefinedCardsDraft(
      db,
      allStages,
      {
        workspaceId: conv.workspace_id,
        conversationId: conv.id,
        mode: "live",
        ...(conv.customer_id ? { customerId: conv.customer_id } : {}),
        messageId: a.messageId,
      },
    );
    const finalSummary = resultSummary(run);

    const [finalConversation, finalWorkspace, finalNewerStaff] = await Promise.all([
      db.from("conversations").select("status").eq("id", conv.id).maybeSingle(),
      db.from("workspaces").select("id, auto_reply_enabled").eq("id", conv.workspace_id).eq("auto_reply_enabled", true).maybeSingle(),
      countNewer("outbound"),
    ]);
    if (finalConversation.error) throw new Error(finalConversation.error.message);
    const finalDecision = evaluatePendingReply({
      status: finalConversation.data?.status as ConvStatus,
      autoReplyEnabled: Boolean(finalWorkspace.data?.auto_reply_enabled),
      newerStaffMessages: finalNewerStaff,
      newerCustomerMessages: 0,
    });
    if (finalDecision.action !== "send") {
      const reason = finalDecision.reason ?? "تعذر إرسال الرد تلقائيًا";
      await releaseClaimed("skipped", { reason, mergedInto: key });
      await finish("skipped", { ...finalSummary, reason });
      return { status: "not_sent", reason };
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
        attachments: run.attachments ?? [],
      })
      .select("id")
      .single();
    if (draft.error) throw new Error(draft.error.message);

    const { deliverDraft } = await import("./channels.server");
    const delivered = await deliverDraft(db, draft.data.id);
    if (run.outcome === "human" || run.outcome === "fallback")
      await db.from("conversations").update({ status: "needs_human" }).eq("id", conv.id);

    const claimedKeys = claimedRows.map((row) => row.idempotency_key);
    const mergedResult = {
      ...finalSummary,
      mergedInto: key,
      outboxId: draft.data.id,
      delivery: delivered.status,
    };
    await Promise.all(
      claimedRows.map((row) =>
        db
          .from("auto_reply_executions")
          .update({ status: "merged", result: mergedResult, updated_at: new Date().toISOString() })
          .eq("id", row.id)
          .eq("status", "merging"),
      ),
    );
    await finish("done", {
      ...finalSummary,
      mergedCount: allStages.length,
      mergedKeys: claimedKeys,
      outboxId: draft.data.id,
      delivery: delivered.status,
    });
    return { status: "sent" };
  } catch (e: any) {
    const reason = String(e?.message ?? e).slice(0, 300);
    await releaseClaimed("failed", { error: reason });
    await finish("failed", { error: reason });
    return { status: "failed", reason };
  }
}

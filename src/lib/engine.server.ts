// Reply engine orchestrator (server-only): executes the 7-stage reply engine, saves state and creates reply drafts.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { draftStatus, handoffNoticeNode } from "@/core/response";
import type { ConversationLease } from "./lease.server";
import { EngineChangedError, selectedEngine } from '@/core/engine2/selection';
import { assertEngineCurrent } from './reply-engine-selection.server';
import { parseAttachments } from '@/core/media';

type DB = SupabaseClient<Database>;
type Conv = Database["public"]["Tables"]["conversations"]["Row"];
const j = (v: unknown) => v as Json;

/** Actual usage (count of real provider calls). Cost stays null: no reliable per-call cost source is available. */
export async function recordUsage(u: { workspace_id: string; system: Database["public"]["Enums"]["business_system"]; metric: string; provider: string; reference: string; key: string; quantity?: number }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.from("usage_records").upsert({ workspace_id: u.workspace_id, system: u.system, metric: u.metric, provider: u.provider, reference: u.reference, idempotency_key: u.key, quantity: u.quantity ?? 1, cost: null, cost_source: null }, { onConflict: "workspace_id,idempotency_key", ignoreDuplicates: true });
  if (r.error) console.error("usage record failed", r.error.message);
}

function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

export interface ProcessArgs { conversationId: string; eventType: "customer_message" | "test_message" | "resume" | "timeout"; text?: string | undefined; messageId?: string | undefined; dedupeKey: string; reuseIntent?: boolean | undefined }
export const ENGINE_ERROR_HANDOVER_REASON = "تعذر تشغيل محرك الردود — تم التحويل للمتابعة البشرية";

/** Registers the event once (dedupe key), runs the 7-stage reply engine and returns generated draft ids. */
export async function processEvent(db: DB, userId: string | null, a: ProcessArgs, _provider?: unknown, _opts: { lease?: ConversationLease } = {}) {
  const conv = must(await db.from("conversations").select("*").eq("id", a.conversationId).maybeSingle()) as Conv | null;
  if (!conv) throw new Error("المحادثة غير موجودة أو لا تملك صلاحية الوصول");
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const ins = await db.from("engine_events").insert({
    ...scope, conversation_id: conv.id, event_type: a.eventType, dedupe_key: a.dedupeKey, actor_id: userId, status: "processed",
    payload: j({ text: a.text ?? null, message_id: a.messageId ?? null }),
  }).select("id").maybeSingle();
  if (ins.error) {
    if (ins.error.code === "23505") return { duplicate: true, drafts: [] as string[] };
    throw new Error(ins.error.message);
  }
  const isInbound = a.eventType === "customer_message" || a.eventType === "test_message";
  if (!isInbound || !a.text?.trim() || !ins.data?.id) {
    return { duplicate: false, eventId: ins.data?.id ?? null, drafts: [] as string[], workflow: { status: "skipped", error: null } };
  }
  if (conv.auto_reply_paused) {
    return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: "paused", error: null } };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const settingsResult = await db.from('system_settings').select('active_reply_engine,reply_engine_revision,auto_reply_enabled').eq('workspace_id', scope.workspace_id).eq('system', scope.system).maybeSingle();
  if (settingsResult.error) throw new Error(settingsResult.error.message);
  const selection = settingsResult.data;
  const engine = selectedEngine(selection?.active_reply_engine);
  const revision = selection?.reply_engine_revision ?? null;
  if (engine === 'off') return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: 'disabled', error: null } };
  try {
    if (engine === 'engine2') {
      const { executeEngine2 } = await import('./engine2.server');
      const { ENGINE2_VERSION } = await import('@/core/engine2/architecture');
      const owner = userId ? userId : (await db.from('workspace_members').select('user_id').eq('workspace_id', scope.workspace_id).eq('role', 'owner').eq('status', 'active').limit(1).single()).data?.user_id;
      if (!owner) throw new Error('مالك مساحة العمل غير متاح');
      const history = must(await db.from('messages').select('id,direction,body,attachments').eq('conversation_id',conv.id).eq('workspace_id',scope.workspace_id).eq('system',scope.system).order('created_at',{ascending:false}).limit(20));
      const current = a.messageId ? history.find(m => m.id === a.messageId) ?? must(await db.from('messages').select('id,body,attachments').eq('id',a.messageId).eq('conversation_id',conv.id).eq('workspace_id',scope.workspace_id).eq('system',scope.system).maybeSingle()) : null;
      const recent = history.filter(m => m.id !== a.messageId).reverse();
      const run = must(await supabaseAdmin.from('engine2_runs').insert({ ...scope, conversation_id: conv.id, created_by: owner, event_id: ins.data.id, message_id: a.messageId ?? null, engine_revision: revision, version: ENGINE2_VERSION, message: current?.body ?? a.text, attachments: current?.attachments ?? [], context_attachments: j(recent.flatMap(m => parseAttachments(m.attachments))), context: JSON.stringify(recent) }).select('*').single());
      const result = await executeEngine2(db, supabaseAdmin, run, true, _opts.lease ? { lease: _opts.lease } : {});
      await assertEngineCurrent(db, scope, 'engine2', revision);
      if (result.status !== 'done') throw new Error(result.error);
      const escalated = result.execution.results.some(x => x.executed_action === 'escalate' && x.confirmed);
      const mode = selection?.auto_reply_enabled === true ? 'auto' : 'review';
      const draft = must(await supabaseAdmin.from('reply_drafts').insert({ ...scope, conversation_id: conv.id, message_id: a.messageId ?? null, event_id: ins.data.id, node_id: escalated ? handoffNoticeNode(`engine2:${run.id}`) : `engine2:${run.id}`, origin: 'engine', mode, status: draftStatus(mode), body: result.finalReply, attachments: j(result.attachments), sources: j({ engine: 'engine2', run_id: run.id, revision }) }).select('id').single());
      must(await supabaseAdmin.from('engine_events').update({ payload: j({ text: a.text, message_id: a.messageId ?? null, engine2: { run_id: run.id, status: 'completed', revision } }) }).eq('id',ins.data.id));
      return { duplicate: false, eventId: ins.data.id, drafts: [draft.id], workflow: { status: escalated ? 'handover' : 'completed', error: null } };
    }
    const { runReplyStages } = await import("./reply-engine.server");
    const r = await runReplyStages(db, conv, { text: a.text, messageId: a.messageId ?? null, key: a.dedupeKey, engineRevision: revision });
    await assertEngineCurrent(db, scope, 'legacy', revision);
    const escalated = r.stage5.next_step === "تصعيد" || r.stage4.decisions.includes("تصعيد لموظف بشري");
    const reason = r.stage5.failure_reason !== "لا يوجد" ? r.stage5.failure_reason : r.stage4.reasons;

    // Stage 7 persistence: save conversation_state on engine_events payload so Stage 1 reads it next turn.
    const up = await supabaseAdmin.from("engine_events").update({
      payload: j({
        text: a.text, message_id: a.messageId ?? null,
        conversation_state: r.conversationState,
        reply_engine: { status: "completed", unified_file: r.unified, stage4: r.stage4, stage5: r.stage5, final_reply: r.finalReply, item_id: r.itemId },
      }),
    }).eq("id", ins.data.id);
    if (up.error) console.error("reply engine state log failed", up.error.message);

    if (escalated) {
      const cur = await supabaseAdmin.from("conversations").select("auto_reply_paused, status").eq("id", conv.id).maybeSingle();
      if (!cur.data?.auto_reply_paused || cur.data.status !== "needs_human") {
        await supabaseAdmin.from("conversations").update({ auto_reply_paused: true, status: "needs_human", pause_reason: reason.slice(0, 400) }).eq("id", conv.id);
        await supabaseAdmin.from("conversation_events").insert({ ...scope, conversation_id: conv.id, event: "handover", details: j({ reason, stage: "reply_engine" }) });
      }
    }

    const drafts: string[] = [];
    if (r.finalReply) {
      const mode = r.autoReplyEnabled ? "auto" : "review";
      const dr = await supabaseAdmin.from("reply_drafts").insert({
        ...scope, conversation_id: conv.id, message_id: a.messageId ?? null, event_id: ins.data.id,
        node_id: escalated ? handoffNoticeNode("reply_engine") : "reply_engine",
        origin: "engine", mode, body: r.finalReply, sources: j({ engine: 'legacy', revision }),
        hold_reason: escalated ? reason.slice(0, 400) : null, status: draftStatus(mode), attachments: j(r.attachments),
      }).select("id").single();
      if (dr.error) throw new Error(dr.error.message);
      drafts.push(dr.data.id);
    }
    return { duplicate: false, eventId: ins.data.id, drafts, workflow: { status: escalated ? "handover" : "completed", error: null } };
  } catch (e) {
    if (e instanceof EngineChangedError) {
      await supabaseAdmin.from('engine_events').update({ payload: j({ text: a.text, message_id: a.messageId ?? null, cancelled: 'engine_changed' }) }).eq('id', ins.data.id);
      return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: 'cancelled', error: null } };
    }
    const errMsg = e instanceof Error ? e.message : String(e);
    await supabaseAdmin.from("engine_events").update({
      status: "failed",
      payload: j({ text: a.text, message_id: a.messageId ?? null, reply_engine: { status: "failed", error: errMsg } }),
    }).eq("id", ins.data.id);
    if (!conv.auto_reply_paused || conv.status !== "needs_human") {
      await supabaseAdmin.from("conversations").update({ auto_reply_paused: true, status: "needs_human", pause_reason: ENGINE_ERROR_HANDOVER_REASON }).eq("id", conv.id);
      const ce = await supabaseAdmin.from("conversation_events").insert({ ...scope, conversation_id: conv.id, event: "handover", details: j({ reason: ENGINE_ERROR_HANDOVER_REASON, error: errMsg }) });
      if (ce.error) console.error("handover log failed", ce.error.message);
    }
    return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: "handover", error: errMsg } };
  }
}

/** No waits exist while automatic replies are off. Kept so the scheduler route stays valid. */
export async function runDueTimeouts(_db: DB, _userId: string | null, _provider?: unknown, _opts: { limit?: number; source?: string } = {}) {
  return { checkedAt: new Date().toISOString(), checked: 0, due: 0, fired: 0, skipped: 0, errors: [] as string[] };
}

/** Human reply: keep the conversation with the team and store the reply as an approved manual draft. */
export async function manualReply(db: DB, userId: string, a: { conversationId: string; body: string; reason: string | null; attachments?: Json }) {
  const conv = must(await db.from("conversations").select("*").eq("id", a.conversationId).maybeSingle()) as Conv | null;
  if (!conv) throw new Error("المحادثة غير موجودة");
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  if (!conv.auto_reply_paused || conv.status !== "needs_human" || conv.pause_reason)
    must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human", pause_reason: null }).eq("id", conv.id));
  const lastIn = await db.from("messages").select("id").eq("conversation_id", conv.id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const draft = must(await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: lastIn.data?.id ?? null, origin: "manual", mode: "human",
    body: a.body, status: "approved", created_by: userId, hold_reason: a.reason, attachments: a.attachments ?? [],
  }).select("id").single());
  return { draftId: draft.id, learningId: null };
}

/** Resume on explicit user choice (no effect on replies until the new engine exists). */
export async function resumeAuto(db: DB, userId: string, conversationId: string) {
  must(await db.from("conversations").update({ auto_reply_paused: false, status: "open" }).eq("id", conversationId));
  return { ok: true, userId };
}

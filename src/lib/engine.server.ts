// Reply engine orchestrator (server-only): executes the eleven-stage reply engine, saves results and creates reply drafts.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { draftStatus, handoffNoticeNode } from "@/core/response";
import type { ConversationLease } from "./lease.server";
import { EngineChangedError, selectedEngine } from '@/core/engine2/selection';
import { assertEngineCurrent } from './reply-engine-selection.server';
import { parseAttachments } from '@/core/media';
import { classifyFailure } from '@/core/engine2/recovery';
import { combinedText, isSupersededRun, SUPERSEDED_RUN_REASON, unansweredInbound } from '@/core/concurrency/queue';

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

/** Registers the event once (dedupe key), runs the eleven-stage reply engine and returns generated draft ids. */
export async function processEvent(db: DB, userId: string | null, a: ProcessArgs, _provider?: unknown, _opts: { lease?: ConversationLease; signal?: AbortSignal } = {}) {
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
      const { executeEngine2 } = await import('./engine2.server');
      const { ENGINE2_VERSION } = await import('@/core/engine2/architecture');
      const owner = userId ? userId : (await db.from('workspace_members').select('user_id').eq('workspace_id', scope.workspace_id).eq('role', 'owner').eq('status', 'active').limit(1).single()).data?.user_id;
      if (!owner) throw new Error('مالك مساحة العمل غير متاح');
      // Page back to the last actual reply: a burst longer than 20 messages must not lose its first details.
      const history: { id: string; direction: string; body: string; attachments: Json; created_at: string }[] = [];
      for (let from = 0; ; from += 100) {
        const batch = must(await db.from('messages').select('id,direction,body,attachments,created_at').eq('conversation_id',conv.id).eq('workspace_id',scope.workspace_id).eq('system',scope.system).order('created_at',{ascending:false}).order('id',{ascending:false}).range(from, from + 99));
        history.push(...batch);
        if (batch.length < 100 || batch.some(m => m.direction === 'outbound')) break;
      }
      const current = a.messageId ? history.find(m => m.id === a.messageId) ?? must(await db.from('messages').select('id,body,attachments').eq('id',a.messageId).eq('conversation_id',conv.id).eq('workspace_id',scope.workspace_id).eq('system',scope.system).maybeSingle()) : null;
      // Consecutive messages: every customer message since the last sent reply is answered together, in order.
      const chronological = [...history].reverse();
      const pending = a.messageId ? unansweredInbound(chronological, a.messageId) : [];
      const pendingIds = new Set(pending.map(m => m.id));
      const recent = chronological.filter(m => m.id !== a.messageId && !pendingIds.has(m.id));
      const message = pending.length > 1 ? combinedText(pending) : (current?.body ?? a.text);
      const pendingAttachments = chronological.filter(m => pendingIds.has(m.id)).flatMap(m => parseAttachments(m.attachments));
      const run = must(await supabaseAdmin.from('engine2_runs').insert({ ...scope, conversation_id: conv.id, created_by: owner, event_id: ins.data.id, message_id: a.messageId ?? null, engine_revision: revision, version: ENGINE2_VERSION, message, attachments: j(pendingAttachments.length ? pendingAttachments : parseAttachments(current?.attachments)), context_attachments: j(recent.flatMap(m => parseAttachments(m.attachments))), context: JSON.stringify(recent) }).select('*').single());
      const result = await executeEngine2(db, supabaseAdmin, run, true, { ...(_opts.lease ? { lease: _opts.lease } : {}), ...(_opts.signal ? { signal: _opts.signal } : {}) });
      await assertEngineCurrent(db, scope, 'engine2', revision);
      if (result.status !== 'done') {
        const last = result.failure?.notes[result.failure.notes.length - 1];
        if ((result.failure?.kind ?? classifyFailure(result.error).kind) === 'missing_info') {
          // Missing information: list the question under "أسئلة ليس لها رد" and hand the conversation to a human.
          const reason = `${last?.reason ?? classifyFailure(result.error).reason}${result.failure ? ` (بعد ${result.failure.notes.length} محاولات)` : ''}`;
          must(await supabaseAdmin.from('reply_drafts').insert({ ...scope, conversation_id: conv.id, message_id: a.messageId ?? null, event_id: ins.data.id, node_id: `engine2:${run.id}`, origin: 'engine', mode: 'held', status: 'draft', body: `تعذر إكمال الرد: ${reason}`, attachments: [], hold_reason: reason, sources: j({ engine: 'engine2', run_id: run.id, revision, failure_kind: 'missing_info', attempts: result.failure?.notes ?? [] }) }).select('id').single());
          // Stop auto replies and hand over until the owner supplies the missing information.
          const pauseReason = `معلومة ناقصة: ${reason}`;
          const moved = must(await supabaseAdmin.from('conversations').update({ auto_reply_paused: true, status: 'needs_human', pause_reason: pauseReason }).eq('id', conv.id).eq('workspace_id', scope.workspace_id).eq('system', scope.system).select('id,status,auto_reply_paused,pause_reason').single());
          if (moved.status !== 'needs_human' || !moved.auto_reply_paused || moved.pause_reason !== pauseReason) throw new Error('تعذر تأكيد نقل المحادثة وحفظ سبب توقف الرد');
          must(await supabaseAdmin.from('conversation_events').insert({ ...scope, conversation_id: conv.id, event: 'handover', details: j({ reason: pauseReason, failure_kind: 'missing_info', run_id: run.id }) }));
          must(await supabaseAdmin.from('engine_events').update({ status: 'failed', payload: j({ text: a.text, message_id: a.messageId ?? null, engine2: { run_id: run.id, status: 'unanswered', attempts: result.failure?.notes ?? [] } }) }).eq('id', ins.data.id));
          return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: 'unanswered', error: reason } };
        }
        throw new Error(last ? `${last.reason} (بعد ${result.failure?.notes.length ?? 0} محاولات)` : result.error);
      }
      const escalated = result.execution.results.some(x => x.executed_action === 'escalate' && x.confirmed);
      const mode = selection?.auto_reply_enabled === true ? 'auto' : 'review';
      const draft = must(await supabaseAdmin.from('reply_drafts').insert({ ...scope, conversation_id: conv.id, message_id: a.messageId ?? null, event_id: ins.data.id, node_id: escalated ? handoffNoticeNode(`engine2:${run.id}`) : `engine2:${run.id}`, origin: 'engine', mode, status: draftStatus(mode), body: result.finalReply, attachments: j(result.attachments), sources: j({ engine: 'engine2', run_id: run.id, revision }) }).select('id').single());
      must(await supabaseAdmin.from('engine_events').update({ payload: j({ text: a.text, message_id: a.messageId ?? null, engine2: { run_id: run.id, status: 'completed', revision } }) }).eq('id',ins.data.id));
      return { duplicate: false, eventId: ins.data.id, drafts: [draft.id], workflow: { status: escalated ? 'handover' : 'completed', error: null } };
  } catch (e) {
    if (isSupersededRun(e)) {
      await supabaseAdmin.from('engine_events').update({ status: 'skipped', error: SUPERSEDED_RUN_REASON, payload: j({ text: a.text, message_id: a.messageId ?? null, cancelled: 'superseded' }) }).eq('id', ins.data.id);
      return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: 'superseded', error: null } };
    }
    if (e instanceof EngineChangedError) {
      await supabaseAdmin.from('engine_events').update({ payload: j({ text: a.text, message_id: a.messageId ?? null, cancelled: 'engine_changed' }) }).eq('id', ins.data.id);
      return { duplicate: false, eventId: ins.data.id, drafts: [] as string[], workflow: { status: 'cancelled', error: null } };
    }
    const errMsg = e instanceof Error ? e.message : String(e);
    const eventResult = await supabaseAdmin.from("engine_events").update({
      status: "failed",
      payload: j({ text: a.text, message_id: a.messageId ?? null, engine2: { status: "failed", error: errMsg } }),
    }).eq("id", ins.data.id);
    if (eventResult.error) console.error('failed engine event save', eventResult.error.message);
    const reason = `${ENGINE_ERROR_HANDOVER_REASON}: ${errMsg}`.slice(0, 300);
    const moved = must(await supabaseAdmin.from("conversations").update({ auto_reply_paused: true, status: "needs_human", pause_reason: reason }).eq("id", conv.id).eq('workspace_id', scope.workspace_id).eq('system', scope.system).select('id,status,auto_reply_paused,pause_reason').single());
    if (moved.status !== 'needs_human' || !moved.auto_reply_paused || moved.pause_reason !== reason) throw new Error('تعذر تأكيد نقل المحادثة وحفظ سبب توقف الرد');
    must(await supabaseAdmin.from("conversation_events").insert({ ...scope, conversation_id: conv.id, event: "handover", details: j({ reason, error: errMsg }) }));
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

// Engine orchestration (server-only). Flow: event → context → intent → workflow → checks → reply or human → record → wait.
// All reads/writes go through the caller's RLS-scoped client; workspace/system come from DB rows, never from the browser.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { finalizeIntent, unavailableEvaluation, intentInputHash, INTENT_RULES_VERSION, type IntentEvaluation, type IntentInput, type IntentProvider } from "@/core/intent";
import { applyInOrder, canHandoff, parseDefinition, runWorkflow, selectFlow, shouldLeaveFlow, WAIT_UNTIL_KEY, type Effect, type FlowCandidate, type RunResult } from "@/core/workflow";
import { choosePath, cleanNeeds, guidanceForPrompt, priceNeedsItem, resolveCurrentItem, resolveSituations, resolveGeneralIntent, selectCards, sourceKindsFor, validateDecision, type GuidanceCard, type Situation } from "@/core/guidance";
import { autoResumeOnReply, cleanFollowup, pauseReasonFor } from "@/core/workflow/followup";
import { decideReply, detectInjection, draftStatus, handoffNoticeNode, filterCited, validateReply, allowedReplySources, numbersIn, type Source } from "@/core/response";
import { answerStatusInquiry, isStatusInquiry, type StatusRecord } from "@/core/response/status";
import { replyGuidanceMedia } from "@/core/guidance/media";
import { answerPhotoRequest, isPhotoRequest, photoAttachments, photoOnly } from "@/core/response/photos";
import { SYSTEMS } from "./systems";
import { billedAiCall } from "./billing.server";
import { estimateInputTokens } from "@/core/billing/pricing";
import { reuseIntentEvaluation } from "@/core/intent/reuse";
import { analyzeRepetition, repetitionClarification, REPETITION_HOLD_REASON } from "@/core/response/repetition";
import { burstText, earlierBurst } from "@/core/response/burst";
import type { ConversationLease } from "./lease.server";
import { buildStageOneIndex, validatePlan, rejectedAsRetrieved, REGISTRY_VERSION, type DataPlan, type IndexContext, type RejectedRequest, type RetrievedData } from "@/core/registry";

type DB = SupabaseClient<Database>;

/** Actual usage (count of real provider calls). Cost stays null: no reliable per-call cost source is available. */
export async function recordUsage(u: { workspace_id: string; system: Database["public"]["Enums"]["business_system"]; metric: string; provider: string; reference: string; key: string; quantity?: number }) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.from("usage_records").upsert({ workspace_id: u.workspace_id, system: u.system, metric: u.metric, provider: u.provider, reference: u.reference, idempotency_key: u.key, quantity: u.quantity ?? 1, cost: null, cost_source: null }, { onConflict: "workspace_id,idempotency_key", ignoreDuplicates: true });
  if (r.error) console.error("usage record failed", r.error.message);
}
/** One call record + token records (only when the provider reported them). Cost stays null: no verified price list is available. */
async function recordAiUsage(scope: { workspace_id: string; system: Database["public"]["Enums"]["business_system"] }, op: "intent" | "reply", reference: string, key: string, u: { model: string; inputTokens: number | null; outputTokens: number | null } | null, provider = "lovable") {
  const p = u ? `${provider}:${u.model}` : provider;
  await recordUsage({ ...scope, metric: `ai_${op}_call`, provider: p, reference, key });
  if (u?.inputTokens != null) await recordUsage({ ...scope, metric: `ai_${op}_input_tokens`, provider: p, reference, key: `${key}:in`, quantity: u.inputTokens });
  if (u?.outputTokens != null) await recordUsage({ ...scope, metric: `ai_${op}_output_tokens`, provider: p, reference, key: `${key}:out`, quantity: u.outputTokens });
}
const j = (v: unknown) => v as Json;

function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

export interface ProcessArgs { conversationId: string; eventType: "customer_message" | "test_message" | "resume" | "timeout"; text?: string | undefined; messageId?: string | undefined; dedupeKey: string; reuseIntent?: boolean | undefined }

/**
 * One conversation is processed by one worker at a time (database lease + fencing token). Callers that also
 * send the result pass their own `lease` so processing and delivery happen under the same lock.
 */
export async function processEvent(db: DB, userId: string | null, a: ProcessArgs, intentProvider: IntentProvider, opts: { lease?: ConversationLease } = {}) {
  // Access check first through the caller's client (RLS); the lease RPC itself is server-only.
  const conv = must(await db.from("conversations").select("*").eq("id", a.conversationId).maybeSingle());
  if (!conv) throw new Error("المحادثة غير موجودة أو لا تملك صلاحية الوصول");
  if (opts.lease) return processLocked(db, userId, a, intentProvider, conv);
  const { withConversationLease } = await import("./lease.server");
  return withConversationLease(conv.id, async () => {
    // Re-read under the lease: another worker may have changed it while we waited.
    const fresh = must(await db.from("conversations").select("*").eq("id", conv.id).single());
    return processLocked(db, userId, a, intentProvider, fresh);
  });
}

async function processLocked(db: DB, userId: string | null, a: ProcessArgs, intentProvider: IntentProvider, conv: Conv) {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };

  // 1. Idempotent event registration
  const ins = await db.from("engine_events").insert({
    ...scope, conversation_id: conv.id, event_type: a.eventType, dedupe_key: a.dedupeKey, actor_id: userId,
    payload: j({ text: a.text ?? null, message_id: a.messageId ?? null }),
  }).select().maybeSingle();
  let event = ins.data as NonNullable<typeof ins.data> | null;
  if (ins.error) {
    if (ins.error.code !== "23505") throw new Error(ins.error.message);
    event = must(await db.from("engine_events").select("*").eq("workspace_id", scope.workspace_id).eq("dedupe_key", a.dedupeKey).single());
    if (event.status !== "failed") return { duplicate: true, eventId: event.id, status: event.status };
  }
  // Atomic claim: only one worker may process an event
  if (!event) throw new Error("تعذر تسجيل الحدث");
  const claimed = must(await db.from("engine_events").update({ status: "processing", attempts: event.attempts + 1, error: null })
    .eq("id", event.id).eq("attempts", event.attempts).in("status", ["received", "failed"]).select("id"));
  if (!claimed.length) return { duplicate: true, eventId: event.id, status: "processing" };
  const eventId = event.id;

  try {
    const out = await pipeline(db, conv, eventId, a, intentProvider);
    await db.from("engine_events").update({ status: "processed" }).eq("id", eventId);
    return { duplicate: false, eventId, ...out };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("engine_events").update({ status: "failed", error: msg.slice(0, 500) }).eq("id", eventId);
    throw new Error(msg);
  }
}

type Conv = Database["public"]["Tables"]["conversations"]["Row"];

/** Recent authoritative transcript (bounded window); notes/drafts are not delivered answers.
 * Prompts use the last 20 and repetition only walks back the current streak, so the full history is never needed. */
export const HISTORY_WINDOW = 200;
async function loadHistory(db: DB, conversationId: string) {
  const page = must(await db.from("messages").select("id, direction, body, created_at").eq("conversation_id", conversationId)
    .neq("direction", "note").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(HISTORY_WINDOW));
  return [...page].reverse();
}

async function pipeline(db: DB, conv: Conv, eventId: string, a: ProcessArgs, intentProvider: IntentProvider) {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  // Guard before classification, card selection, workflow effects and paid generation.
  const live = must(await db.from("conversations").select("auto_reply_paused, status, pause_reason").eq("id", conv.id).single());
  // Customer came back after the follow-up handed over for silence: resume so their order/question is handled.
  if (autoResumeOnReply(live, a.eventType)) {
    must(await db.from("conversations").update({ auto_reply_paused: false, status: "open", pause_reason: null }).eq("id", conv.id));
    must(await db.from("workflow_executions").update({ status: "waiting" }).eq("conversation_id", conv.id).eq("status", "paused"));
    const ce = await db.from("conversation_events").insert({ ...scope, conversation_id: conv.id, event: "auto_resumed",
      details: j({ reason: "عاد العميل بعد انتهاء مهلة المتابعة — استؤنف الرد التلقائي", event_id: eventId }) });
    if (ce.error) console.error("auto resume log failed", ce.error.message);
    live.auto_reply_paused = false; live.status = "open";
    conv.auto_reply_paused = false; conv.status = "open";
  }
  if (live.auto_reply_paused) return { drafts: [], workflow: { status: "paused", error: null }, intentError: null };
  const transcript = await loadHistory(db, conv.id);
  let currentIndex = a.messageId ? transcript.findIndex((m) => m.id === a.messageId) : -1;
  if (!a.messageId && (a.eventType === "customer_message" || a.eventType === "test_message")) {
    for (let i = transcript.length - 1; i >= 0; i--) {
      const row = transcript[i];
      if (row?.direction === "inbound" && (a.text == null || row.body === a.text)) { currentIndex = i; break; }
    }
  }
  if (a.messageId && currentIndex < 0) throw new Error("تعذر العثور على الرسالة الحالية في سجل المحادثة");
  const priorHistory = currentIndex >= 0 ? transcript.slice(0, currentIndex) : transcript;
  let message = a.text ?? transcript.filter((m) => m.direction === "inbound").at(-1)?.body ?? "";
  const repetition = a.eventType === "customer_message" || a.eventType === "test_message"
    ? analyzeRepetition(priorHistory, message) : { decision: "normal" as const, answeredRepeats: 0 };
  if (repetition.decision !== "normal") {
    const [settings, latest, existing] = await Promise.all([
      db.from("system_settings").select("*").eq("workspace_id", conv.workspace_id).eq("system", conv.system).maybeSingle(),
      db.from("intent_evaluations").select("id").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      db.from("reply_drafts").select("id").eq("event_id", eventId).eq("node_id", "repetition").limit(1),
    ]);
    const previousDraft = must(existing)[0];
    if (previousDraft) return { drafts: [previousDraft.id], repetition, intentError: null };
    const config = must(settings);
    const held = repetition.decision === "hold";
    const mode = held ? "held" : config?.auto_reply_enabled ? "auto" : "review";
    if (held) {
      // Held is a draft mode, not a conversation enum; use the established per-chat pause.
      must(await db.from("conversations").update({ auto_reply_paused: true }).eq("id", conv.id));
      must(await db.from("workflow_executions").update({ status: "paused" }).eq("conversation_id", conv.id).in("status", ["running", "waiting"]));
      must(await db.from("reply_drafts").update({ status: "cancelled", hold_reason: REPETITION_HOLD_REASON })
        .eq("conversation_id", conv.id).eq("origin", "engine").in("status", ["approved", "needs_review"]));
    }
    const row = must(await db.from("reply_drafts").insert({
      ...scope, conversation_id: conv.id, event_id: eventId, message_id: a.messageId ?? null,
      intent_evaluation_id: must(latest)?.id ?? null, node_id: "repetition", origin: "engine", mode,
      body: held ? "" : repetitionClarification(message, { language: config?.ai_language, tone: config?.ai_tone, instructions: config?.ai_instructions ?? undefined }),
      sources: j([]), attachments: j([]), status: draftStatus(mode),
      hold_reason: held ? REPETITION_HOLD_REASON : "استيضاح بعد تكرار رسالة أُجيب عنها",
    }).select("id").single());
    must(await db.from("guidance_decisions").insert({ ...scope, conversation_id: conv.id, event_id: eventId,
      path: "no_data", path_reason: "فحص تكرار المحادثة قبل التوليد", card_ids: [], data_needed: j([]),
      data_status: j(repetition), decision: j({ action: held ? "hold" : "ask_info", mode, reason: held ? REPETITION_HOLD_REASON : "تكرار أول بعد الرد" }),
    }));
    return { drafts: held ? [] : [row.id], repetition, workflow: { status: held ? "paused" : "none", error: null }, intentError: null };
  }
  // Quick consecutive messages: earlier unanswered ones in the same burst are answered together with this one.
  if ((a.eventType === "customer_message" || a.eventType === "test_message") && currentIndex >= 0)
    message = burstText(earlierBurst(transcript, currentIndex), message);
  // 2. Context
  const [prevEvals, customer, itemRes, settings, convEvents, gCards, gSits, catalog, shipRates] = await Promise.all([
    db.from("intent_evaluations").select("*").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(5),
    conv.customer_id ? db.from("customers").select("name, notes").eq("id", conv.customer_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    conv.item_id ? db.from("catalog_items").select("*").eq("id", conv.item_id).eq("system", conv.system).maybeSingle() : Promise.resolve({ data: null, error: null }),
    db.from("system_settings").select("*").eq("workspace_id", conv.workspace_id).eq("system", conv.system).maybeSingle(),
    db.from("conversation_events").select("event").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(10),
    db.from("guidance_cards").select("*").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("status", "active"),
    db.from("guidance_situations").select("id, name").eq("workspace_id", conv.workspace_id).eq("system", conv.system).limit(500),
    db.from("catalog_items").select("id, name").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("status", "active").limit(200),
    db.from("shipping_rates").select("region").eq("workspace_id", conv.workspace_id).eq("system", conv.system).limit(100),
  ]);
  let item = itemRes;
  const catalogItems = (catalog.data ?? []) as { id: string; name: string }[];
  // Single active item: link it from the first message so nothing ever asks "which product?".
  if (catalogItems.length === 1) {
    const auto = resolveCurrentItem(conv.item_id, null, catalogItems.map((x) => x.id));
    if (auto.changed && auto.itemId) {
      must(await db.from("conversations").update({ item_id: auto.itemId }).eq("id", conv.id));
      conv.item_id = auto.itemId;
      item = await db.from("catalog_items").select("*").eq("id", auto.itemId).eq("system", conv.system).maybeSingle();
    }
  }
  const guidance = { cards: (gCards.data ?? []) as GuidanceCard[], situations: (gSits.data ?? []) as Situation[] };
  const history = (currentIndex >= 0 ? transcript.slice(0, currentIndex + 1) : transcript).slice(-20);
  const previous = (must(prevEvals) ?? []).map((p) => ({ primary_intent: p.primary_intent, confidence: Number(p.confidence), state: p.state as IntentEvaluation["state"] }));
  const opTable = conv.system === "ecommerce" ? "orders" : "bookings";
  const op = must(await db.from(opTable).select("id, status").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(1));

  // 3. Intent (re-evaluated on every message or influential event; history is append-only)
  const last = must(prevEvals)?.[0] ?? null;
  const hash = intentInputHash(conv.system, message, op[0]?.status ?? null, conv.item_id);
  let evaluation: IntentEvaluation;
  let intentError: string | null = null;
  let model: string | null = null;
  const carry = (provider: string): IntentEvaluation => {
    if (!last) throw new Error("لا يوجد تقييم سابق لإعادة استخدامه");
    return reuseIntentEvaluation(last, provider);
  };
  if ((a.eventType === "resume" || a.eventType === "timeout") && last) {
    evaluation = carry("carry");
  } else if (a.reuseIntent && last && last.provider !== "unavailable") {
    // Re-run after a learning approval on the same question: keep the earlier analysis (what was asked and what it needs);
    // the newly approved card fills the gap through the normal retrieval + writer path below.
    evaluation = carry("relearn");
  } else if (a.eventType === "timeout") {
    evaluation = unavailableEvaluation(previous, "حدث انتهاء مهلة — بدون تحليل نية");
  } else if (last && last.input_hash === hash && last.provider !== "unavailable" && last.rules_version === INTENT_RULES_VERSION) {
    // Duplicate input: reuse last result, no AI call, no new signals.
    evaluation = carry("dedupe");
  } else if (!intentProvider.available()) {
    evaluation = unavailableEvaluation(previous, "مزود الذكاء الاصطناعي غير متاح");
  } else {
    const input: IntentInput = {
      system: conv.system, currentMessage: message, history,
      customer: customer.data ? { name: customer.data.name, notes: (customer.data as { notes?: string | null }).notes?.slice(0, 500) ?? null } : null,
      shippingRegions: ((shipRates.data ?? []) as { region: string }[]).map((r) => r.region),
      item: item.data ? { name: item.data.name, summary: item.data.summary } : null,
      operation: op[0] ? { kind: conv.system === "ecommerce" ? "order" : "booking", status: op[0].status } : null,
      previous, events: (convEvents.data ?? []).map((e) => e.event),
      situations: guidance.situations.map((x) => ({ id: x.id, name: x.name })), previousGeneral: last?.general_intent ?? null,
      items: catalogItems,
    };
    try {
      const raw = intentProvider.name === "lovable-ai"
        ? await billedAiCall(scope, { operation: "ai_intent_call", key: `${eventId}:intent`, reference: eventId, estInputTokens: estimateInputTokens(JSON.stringify(input).length) }, () => intentProvider.evaluate(input), (r) => r.usage)
        : await intentProvider.evaluate(input);
      evaluation = finalizeIntent(raw, previous, intentProvider.name, conv.system);
      model = intentProvider.model ?? null;
      await recordAiUsage(scope, "intent", eventId, `${eventId}:intent`, intentProvider.name === "lovable-ai" ? raw.usage ?? null : null, intentProvider.name);
    }
    catch (e) { intentError = e instanceof Error ? e.message : String(e); evaluation = unavailableEvaluation(previous, intentError); }
  }
  // Current item is re-evaluated each message: switch when the customer clearly moved to another known item.
  if (evaluation.provider === "lovable-ai" || evaluation.provider === intentProvider.name) {
    const cur = resolveCurrentItem(conv.item_id, evaluation.item_id, catalogItems.map((x) => x.id));
    if (cur.changed) {
      must(await db.from("conversations").update({ item_id: cur.itemId }).eq("id", conv.id));
      conv.item_id = cur.itemId;
      item = cur.itemId ? await db.from("catalog_items").select("*").eq("id", cur.itemId).eq("system", conv.system).maybeSingle() : { data: null, error: null } as typeof item;
    }
  }
  evaluation.general_intent = resolveGeneralIntent(last?.general_intent ?? null, evaluation.general_intent ?? null, Boolean(evaluation.topic_changed));
  const evalRow = must(await db.from("intent_evaluations").insert({
    situations: j(evaluation.situations ?? []), needs: j(evaluation.needs ?? []), topic_changed: evaluation.topic_changed ?? false,
    general_intent: evaluation.general_intent ?? null, message_intent: evaluation.message_intent ?? null,
    ...scope, conversation_id: conv.id, event_id: eventId, customer_id: conv.customer_id, item_id: conv.item_id,
    order_id: conv.system === "ecommerce" ? op[0]?.id ?? null : null, booking_id: conv.system === "services" ? op[0]?.id ?? null : null,
    primary_intent: evaluation.primary_intent,
    sub_intents: j(evaluation.sub_intents), alternatives: j(evaluation.alternatives), confidence: evaluation.confidence,
    state: evaluation.state, evidence: j(evaluation.evidence), contradicting_evidence: j(evaluation.contradicting_evidence),
    missing_info: j(evaluation.missing_info), conflicts: j(evaluation.conflicts),
    previous_intent: evaluation.previous_intent, changed: evaluation.changed, change_reason: evaluation.change_reason,
    next_intent: evaluation.next_intent, recommended_action: evaluation.recommended_action, needs_human: evaluation.needs_human,
    signals: j(evaluation.signals), provider: evaluation.provider, model, rules_version: INTENT_RULES_VERSION, input_hash: hash,
  }).select("id").single());

  // 4. Workflow
  const run: { status: string; current: string; effects: Effect[]; executionId: string | null; error: string | undefined } = await advanceWorkflow(db, conv, eventId, a, message, evaluation, evalRow.id);

  // 5. Effects (registered actions only, idempotent per event+node+index)
  const drafts: string[] = [];
  const res = await applyInOrder(run.effects, async (eff) => {
    const r = await applyEffect(db, conv, eff, { eventId, evaluation, evalId: evalRow.id, executionId: run.executionId, message, history, item: item.data, settings: settings.data, providerAvailable: intentProvider.available() && !intentError, messageId: a.messageId ?? null, guidance, catalogItems, eventType: a.eventType });
    if (r) drafts.push(r);
  });
  if (res.failed && run.executionId) {
    // Failed action: stop the run; later effects (which depend on it) are not applied.
    await db.from("workflow_execution_steps").insert({ ...scope, execution_id: run.executionId, event_id: eventId, node_id: res.failed.effect.nodeId, node_type: "action", outcome: "action_failed", reason: res.failed.error.slice(0, 300), result: j({ action: res.failed.effect.action.type, skipped: run.effects.length - res.applied - 1 }) });
    await db.from("workflow_executions").update({ status: "failed", error: `فشل الإجراء ${res.failed.effect.action.type}: ${res.failed.error}`.slice(0, 500) }).eq("id", run.executionId);
    run.status = "failed"; run.error = res.failed.error;
  } else if (res.failed) throw new Error(res.failed.error);
  // No workflow active → still produce a reply decision directly.
  if (!run.executionId && a.eventType !== "resume" && a.eventType !== "timeout") {
    const r = await applyEffect(db, conv, { idempotencyKey: `${eventId}:direct:0`, nodeId: "direct", action: { type: "draft_reply" } },
      { eventId, evaluation, evalId: evalRow.id, executionId: null, message, history, item: item.data, settings: settings.data, providerAvailable: intentProvider.available() && !intentError, messageId: a.messageId ?? null, guidance, catalogItems, eventType: a.eventType });
    if (r) drafts.push(r);
  }
  return { intent: evaluation, workflow: { status: run.status, current: run.current, error: run.error ?? null, executionId: run.executionId }, drafts, intentError };
}

type Exec = Database["public"]["Tables"]["workflow_executions"]["Row"];

async function advanceWorkflow(db: DB, conv: Conv, eventId: string, a: ProcessArgs, message: string, ev: IntentEvaluation, evalId: string) {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const input = { eventId, eventType: a.eventType, message, intent: ev, now: Date.now() };
  const step = (execId: string, s: { node_id: string; node_type: string; outcome: string; reason: string | null; result: Record<string, unknown> }) =>
    db.from("workflow_execution_steps").insert({ ...scope, execution_id: execId, event_id: eventId, ...s, result: j(s.result) }).then((r) => { if (r.error) throw new Error(r.error.message); });
  const found = await db.from("workflow_executions").select("*").eq("conversation_id", conv.id).in("status", ["running", "waiting", "paused"]).order("created_at", { ascending: false }).limit(2);
  if (found.error) throw new Error(found.error.message);
  let exec: Exec | null = found.data[0] ?? null;
  // Never keep two concurrent runs for one conversation: stop older strays.
  for (const extra of found.data.slice(1)) {
    await db.from("workflow_executions").update({ status: "stopped", error: "أُوقف: تشغيل آخر نشط لنفس المحادثة" }).eq("id", extra.id);
  }
  // Manual control: a paused run is never resumed by events, only by explicit resume.
  if (exec?.status === "paused") return { status: "paused", current: exec.current_node ?? "", effects: [] as Effect[], executionId: exec.id, error: undefined };

  // Re-evaluate: intent changed and current flow no longer fits → stop it and pick again.
  if (exec && a.eventType !== "timeout") {
    const ver = must(await db.from("flow_versions").select("definition").eq("id", exec.flow_version_id).single());
    const def = parseDefinition(ver.definition);
    if (def && shouldLeaveFlow(def, input)) {
      const reason = `تغيرت النية من ${ev.previous_intent ?? "—"} إلى ${ev.primary_intent ?? "—"} ولم تعد شروط المسار متحققة`;
      await step(exec.id, { node_id: exec.current_node ?? def.start, node_type: "flow", outcome: "flow_left", reason, result: { evaluation_id: evalId, intent: ev.primary_intent, previous_intent: ev.previous_intent } });
      must(await db.from("workflow_executions").update({ status: "stopped", error: reason }).eq("id", exec.id));
      exec = null;
    }
  }

  let hops = 0;
  let pendingFlowId: string | null = null;
  let fromFlowId: string | null = null;
  const allEffects: Effect[] = [];
  let last: RunResult | null = null;
  while (hops++ < 3) {
    let resuming = true;
    if (!exec) {
      if (a.eventType === "timeout" || a.eventType === "resume") break; // these never start new runs
      const picked = await pickFlow(db, conv, pendingFlowId, input);
      if (!picked) break;
      exec = must(await db.from("workflow_executions").insert({ ...scope, conversation_id: conv.id, flow_id: picked.flow.id, flow_version_id: picked.versionId, status: "running", current_node: picked.flow.def.start }).select().single());
      await step(exec.id, { node_id: picked.flow.def.start, node_type: "flow", outcome: pendingFlowId ? "flow_handoff" : "flow_selected", reason: picked.reason,
        result: { evaluation_id: evalId, intent: ev.primary_intent, confidence: ev.confidence, signals: ev.signals, from_flow_id: fromFlowId } });
      resuming = false;
    }
    const ver = must(await db.from("flow_versions").select("definition").eq("id", exec.flow_version_id).single());
    const def = parseDefinition(ver.definition);
    if (!def) throw new Error("تعريف المسار تالف");
    last = runWorkflow(def, { current: exec.current_node ?? def.start, stepCount: exec.step_count, budget: exec.step_budget, context: (exec.context ?? {}) as Record<string, string> }, input, resuming);
    if (last.steps.length)
      must(await db.from("workflow_execution_steps").insert(last.steps.map((s) => ({ ...scope, execution_id: exec!.id, event_id: eventId, node_id: s.node_id, node_type: s.node_type, outcome: s.outcome, reason: s.reason, result: j(s.result) }))));
    let status: string = last.status === "handoff" ? "completed" : last.status;
    let error = last.error ?? null;
    if (last.status === "handoff") {
      const target = last.handoffFlowId ? (await db.from("flows").select("id, workspace_id, system, status").eq("id", last.handoffFlowId).maybeSingle()).data : null;
      if (!canHandoff(scope, target) || target!.status !== "active") {
        status = "failed"; error = "رُفض الانتقال: المسار الهدف غير نشط أو من نظام/مساحة عمل أخرى";
        await step(exec.id, { node_id: last.current, node_type: "goto_flow", outcome: "handoff_rejected", reason: error, result: { target_flow_id: last.handoffFlowId } });
        last = { ...last, status: "failed", error };
      }
    }
    must(await db.from("workflow_executions").update({ status, current_node: last.current, step_count: last.stepCount, context: j(last.context), error }).eq("id", exec.id));
    allEffects.push(...last.effects.map((e) => ({ ...e, executionId: exec!.id })));
    if (last.status !== "handoff") break;
    pendingFlowId = last.handoffFlowId ?? null;
    fromFlowId = exec.flow_id;
    exec = null;
  }
  if (hops > 3 && last?.status === "handoff") last = { ...last, status: "failed", error: "تجاوز حد الانتقالات بين المسارات" };
  return { status: last?.status ?? "none", current: last?.current ?? "", effects: allEffects, executionId: exec?.id ?? null, error: last?.error };
}

async function pickFlow(db: DB, conv: Conv, flowId: string | null, input: Parameters<typeof selectFlow>[2]) {
  let q = db.from("flows").select("id, item_id, system, current_version_id").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("status", "active").not("current_version_id", "is", null);
  if (flowId) q = q.eq("id", flowId);
  const flows = must(await q);
  if (!flows.length) return null;
  const vers = must(await db.from("flow_versions").select("id, definition").in("id", flows.map((f) => f.current_version_id!)));
  const cands: (FlowCandidate & { versionId: string })[] = [];
  for (const f of flows) {
    const def = parseDefinition(vers.find((v) => v.id === f.current_version_id)?.definition);
    if (def) cands.push({ id: f.id, item_id: f.item_id, system: f.system, def, versionId: f.current_version_id! });
  }
  // Explicit handoff ignores triggers (the source flow decided), but still requires a valid same-system flow.
  const sel = flowId ? selectFlow(cands.map((c) => ({ ...c, item_id: null, def: { ...c.def, triggers: undefined } })), conv, input) : selectFlow(cands, conv, input);
  if (!sel) return null;
  const c = cands.find((x) => x.id === sel.flow.id)!;
  return { flow: c, versionId: c.versionId, reason: flowId ? "انتقال صريح من مسار آخر" : sel.reason };
}

type Processor = (conversationId: string, dedupeKey: string) => Promise<{ duplicate?: boolean; workflow?: { status: string; error: string | null } }>;

/**
 * Fire due wait timeouts. With an RLS client this covers the caller's workspaces; the scheduler uses the admin client.
 * Exactly-once: each wait deadline maps to one dedupe key; engine_events' unique key + atomic claim lets only one worker run it.
 * Paused (manual takeover), stopped, completed and failed runs are never selected.
 */
export async function runDueTimeouts(db: DB, userId: string | null, intentProvider: IntentProvider, opts: { limit?: number; source?: string; process?: Processor } = {}) {
  const { isTimeoutDue, timeoutDedupeKey, WAIT_UNTIL_KEY: K } = await import("@/core/workflow");
  const checkedAt = new Date();
  const rows = must(await db.from("workflow_executions").select("id, workspace_id, system, conversation_id, current_node, status, context").eq("status", "waiting").order("updated_at", { ascending: true }).limit(opts.limit ?? 200));
  const due = rows.filter((r) => isTimeoutDue(r.status, r.context as Record<string, string> | null, checkedAt.getTime()));
  const run: Processor = opts.process ?? (async (conversationId, dedupeKey) => processEvent(db, userId, { conversationId, eventType: "timeout", dedupeKey }, intentProvider) as never);
  let fired = 0, skipped = 0; const errors: string[] = [];
  for (const r of due) {
    const ctx = r.context as Record<string, string>;
    const key = timeoutDedupeKey(r.id, ctx);
    const log = (outcome: string, reason: string | null, extra: Record<string, unknown>) =>
      db.from("workflow_execution_steps").insert({ workspace_id: r.workspace_id, system: r.system, execution_id: r.id, node_id: r.current_node ?? "", node_type: "timeout_check", outcome, reason,
        result: j({ checked_at: checkedAt.toISOString(), wait_until: new Date(Number(ctx[K])).toISOString(), source: opts.source ?? "manual", ...extra }) });
    try {
      const out = await run(r.conversation_id, key);
      if (out.duplicate) { skipped++; continue; } // another worker already handled this deadline
      fired++;
      await log("timeout_checked", out.workflow?.error ?? null, { result: out.workflow?.status ?? "none" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(msg);
      await log("timeout_error", msg.slice(0, 300), {});
    }
  }
  return { checkedAt: checkedAt.toISOString(), checked: rows.length, due: due.length, fired, skipped, errors };
}

/**
 * The only factual reply sources: the product/service page (item, variants, item knowledge) and the customer's own
 * records (profile, orders/bookings). Guidance cards are appended after card selection; history is context only.
 * Manual replies / learning cases are never read here (kept as history only).
 */
export async function collectSources(db: DB, conv: Conv, item: Database["public"]["Tables"]["catalog_items"]["Row"] | null): Promise<Source[]> {
  const out: Source[] = [];
  const itemOk = !!item && item.status === "active" && item.workspace_id === conv.workspace_id && item.system === conv.system;
  const attrs = (v: unknown) => v && typeof v === "object" && !Array.isArray(v) ? Object.entries(v).map(([key, value]) => `${key}: ${JSON.stringify(value)}`) : [];
  if (itemOk && item) {
    out.push({ id: `item:${item.id}`, kind: "item", title: item.name,
      body: [item.summary, item.description, item.price != null ? `السعر: ${item.price} ${item.currency}` : null, ...attrs(item.attributes)].filter(Boolean).join("\n") });
    const [v, k] = await Promise.all([
      db.from("item_variants").select("*").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("item_id", item.id),
      db.from("item_knowledge").select("id, kind, title, body").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("item_id", item.id),
    ]);
    for (const x of must(v) ?? []) out.push({ id: `variant:${x.id}`, kind: "variant", title: `باقة ${x.name}`, body: [x.price != null ? `السعر: ${x.price} ${item.currency}` : null, ...attrs(x.attributes), x.notes].filter(Boolean).join("\n") });
    for (const x of must(k) ?? []) if (x.body?.trim()) out.push({ id: `item:${item.id}:${x.id}`, kind: "item", title: `${item.name} — ${x.title}`, body: x.body });
  }
  const customerId = (conv as { customer_id?: string | null }).customer_id;
  if (customerId) {
    const opTable = conv.system === "ecommerce" ? "orders" : "bookings";
    const [c, ops] = await Promise.all([
      db.from("customers").select("id, name, phone, email, notes, address, governorate, workspace_id, system").eq("id", customerId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).limit(1),
      opTable === "orders"
        ? db.from("orders").select("id, reference, status, total, currency, created_at, order_items(item_name, quantity)").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", customerId).order("created_at", { ascending: false }).limit(10)
        : db.from("bookings").select("id, status, scheduled_at, created_at, catalog_items(name)").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", customerId).order("created_at", { ascending: false }).limit(10),
    ]);
    const cust = (must(c) ?? [])[0];
    if (cust) {
      const lines = [`الاسم: ${cust.name}`, cust.phone ? `الهاتف: ${cust.phone}` : null, cust.email ? `البريد: ${cust.email}` : null, cust.address ? `العنوان: ${cust.address}${cust.governorate ? ` - ${cust.governorate}` : ""}` : null, cust.notes ? `ملاحظات: ${cust.notes}` : null];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const o of (must(ops as { data: unknown[] | null; error: { message: string } | null }) ?? []) as any[]) {
        if (opTable === "orders") lines.push(`طلب ${o.reference ?? ""} — الحالة المسجلة: ${o.status}${o.total != null ? ` — الإجمالي: ${o.total} ${o.currency}` : ""}${Array.isArray(o.order_items) && o.order_items.length ? ` — ${o.order_items.map((i: any) => `${i.item_name}×${i.quantity}`).join("، ")}` : ""}`);
        else lines.push(`حجز ${o.catalog_items?.name ?? ""} — الحالة المسجلة: ${o.status}${o.scheduled_at ? ` — الموعد: ${o.scheduled_at}` : ""}`);
      }
      out.push({ id: `customer:${cust.id}`, kind: "customer", title: "سجل العميل", body: lines.filter(Boolean).join("\n") });
    }
  }
  return allowedReplySources(out);
}

/**
 * Order/booking status inquiry: reads the live recorded status for the verified customer (never history),
 * answers with a fixed template, or hands over to a human when the record is missing/ambiguous/conflicting.
 */
async function answerStatus(db: DB, conv: Conv, eff: Effect, c: { eventId: string; evalId: string; executionId: string | null; message: string; messageId: string | null;
  settings: Database["public"]["Tables"]["system_settings"]["Row"] | null }): Promise<string> {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const customerId = conv.customer_id;
  let result: ReturnType<typeof answerStatusInquiry>;
  try {
    const [cust, ch, ops] = customerId ? await Promise.all([
      db.from("customers").select("id, workspace_id, system, status").eq("id", customerId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).maybeSingle(),
      db.from("customer_channels").select("id").eq("customer_id", customerId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("channel", conv.channel).limit(1),
      conv.system === "ecommerce"
        ? db.from("orders").select("id, workspace_id, system, customer_id, status, reference").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", customerId).order("created_at", { ascending: false }).limit(20)
        : db.from("bookings").select("id, workspace_id, system, customer_id, status, scheduled_at, catalog_items(name)").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", customerId).order("created_at", { ascending: false }).limit(20),
    ]) : [null, null, null];
    const rows = (ops ? must(ops as { data: unknown[] | null; error: { message: string } | null }) ?? [] : []) as (StatusRecord & { catalog_items?: { name: string } | null })[];
    const records: StatusRecord[] = rows.map((r) => ({ ...r, item_name: r.catalog_items?.name ?? null }));
    result = answerStatusInquiry({ system: conv.system, workspaceId: conv.workspace_id, conversationCustomerId: customerId,
      identityVerified: conv.is_test || !!(ch && must(ch).length), customer: cust ? must(cust) : null, records, message: c.message });
  } catch (e) { console.error("status lookup failed", e); result = { action: "handoff", reason: "تعذر قراءة الحالة المسجلة" }; }
  if (result.action === "reply") {
    const check = validateReply(result.body, [result.source], []);
    if (!check.ok) result = { action: "handoff", reason: `فشل التحقق: ${check.issues.join(" | ")}`.slice(0, 500) };
  }
  let mode: "auto" | "review" | "human" = "human";
  let hold: string | null = result.action === "handoff" ? result.reason : null;
  if (result.action === "reply") {
    mode = c.settings?.auto_reply_enabled ? "auto" : "review";
    if (mode === "auto" && detectInjection(c.message)) { mode = "review"; hold = "رسالة العميل تحاول تغيير التعليمات — تحتاج مراجعة"; }
  } else {
    must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id));
    conv.auto_reply_paused = true;
  }
  const gl = await db.from("guidance_decisions").insert({ ...scope, conversation_id: conv.id, event_id: c.eventId, path: "analyze_fetch_compose", path_reason: "استفسار حالة — قراءة السجل الحالي",
    card_ids: [], data_needed: j(["operation_status"]), data_status: j({ status_inquiry: true, record_id: result.action === "reply" ? result.recordId : null }),
    decision: j({ action: result.action === "reply" ? "reply" : "handoff", reason: hold, mode }) });
  if (gl.error) console.error("guidance decision log failed", gl.error.message);
  const row = must(await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
    node_id: eff.nodeId, origin: "engine", mode, body: result.action === "reply" ? result.body : "",
    sources: j(result.action === "reply" ? [{ id: result.source.id, kind: result.source.kind, title: result.source.title }] : []), hold_reason: hold,
    status: draftStatus(mode), attachments: j([]),
  }).select("id").single());
  return row.id;
}

const dedupeMedia = <T extends { path: string }>(list: T[]): T[] => [...new Map(list.map((a) => [a.path, a])).values()];

/** Fixed photo reply: the current item's uploaded pictures as attachments; asks which item when unknown, else hands over. */
async function answerPhotos(db: DB, conv: Conv, eff: Effect, c: { eventId: string; evalId: string; executionId: string | null; message: string; messageId: string | null;
  item: Database["public"]["Tables"]["catalog_items"]["Row"] | null; catalogItems?: { id: string; name: string }[];
  settings: Database["public"]["Tables"]["system_settings"]["Row"] | null }): Promise<string> {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const result = answerPhotoRequest({ item: c.item, itemsCount: c.catalogItems?.length ?? 0, workspaceId: conv.workspace_id, itemTerm: SYSTEMS[conv.system].terms.item });
  let mode: "auto" | "review" | "human" = "human";
  let hold: string | null = result.action === "handoff" ? result.reason : null;
  if (result.action !== "handoff") {
    mode = c.settings?.auto_reply_enabled ? "auto" : "review";
    if (result.action === "clarify") hold = "سؤال استيضاحي — أي منتج يريد صوره";
    if (mode === "auto" && detectInjection(c.message)) { mode = "review"; hold = "رسالة العميل تحاول تغيير التعليمات — تحتاج مراجعة"; }
  } else {
    must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id));
    conv.auto_reply_paused = true;
  }
  const gl = await db.from("guidance_decisions").insert({ ...scope, conversation_id: conv.id, event_id: c.eventId, path: "single_call", path_reason: "طلب صور — إرسال صور المنتج المرفوعة",
    card_ids: [], data_needed: j(["item_details"]), data_status: j({ photo_request: true, item_id: c.item?.id ?? null, photos: result.action === "reply" ? result.attachments.length : 0 }),
    decision: j({ action: result.action === "handoff" ? "handoff" : result.action === "clarify" ? "ask_info" : "reply", reason: hold, mode }) });
  if (gl.error) console.error("guidance decision log failed", gl.error.message);
  const row = must(await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
    node_id: eff.nodeId, origin: "engine", mode, body: result.action === "handoff" ? "" : result.body,
    sources: j(result.action === "reply" ? [{ id: result.source.id, kind: result.source.kind, title: result.source.title }] : []), hold_reason: hold,
    status: draftStatus(mode), attachments: j(result.action === "reply" ? result.attachments : []),
  }).select("id").single());
  return row.id;
}

async function applyEffect(db: DB, conv: Conv, eff: Effect, c: {
  eventId: string; evaluation: IntentEvaluation; evalId: string; executionId: string | null; message: string;
  history: { direction: string; body: string }[]; item: Database["public"]["Tables"]["catalog_items"]["Row"] | null;
  settings: Database["public"]["Tables"]["system_settings"]["Row"] | null; providerAvailable: boolean; messageId: string | null;
  guidance?: { cards: GuidanceCard[]; situations: Situation[] };
  catalogItems?: { id: string; name: string }[];
  eventType?: ProcessArgs["eventType"];
}): Promise<string | null> {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  if (eff.action.type === "request_human" || eff.action.type === "pause_auto_reply") {
    // Re-read live state before acting
    const live = must(await db.from("conversations").select("auto_reply_paused, status").eq("id", conv.id).single());
    if (!live.auto_reply_paused || (eff.action.type === "request_human" && live.status !== "needs_human"))
      must(await db.from("conversations").update({ auto_reply_paused: true, pause_reason: pauseReasonFor(c.eventType ?? ""), ...(eff.action.type === "request_human" ? { status: "needs_human" as const } : {}) }).eq("id", conv.id));
    conv.auto_reply_paused = true;
    return null;
  }
  if (eff.action.type !== "draft_reply") return null;
  // Duplicate protection: one draft per event+node
  const dup = must(await db.from("reply_drafts").select("id").eq("event_id", c.eventId).eq("node_id", eff.nodeId).limit(1));
  if (dup[0]) return dup[0].id;
  const live = must(await db.from("conversations").select("auto_reply_paused").eq("id", conv.id).single());
  if (live.auto_reply_paused) return null;
  if (!live.auto_reply_paused && isStatusInquiry(c.evaluation.primary_intent, cleanNeeds(c.evaluation.needs), c.message))
    return answerStatus(db, conv, eff, c);
  // Photo requests: send the item's real uploaded pictures (fixed text, no AI, no links). Mixed questions attach them below.
  const photoAsk = isPhotoRequest(c.message);
  if (photoAsk && photoOnly(cleanNeeds(c.evaluation.needs))) return answerPhotos(db, conv, eff, c);
  // Order taking (shops): collect delivery details, save the order, then confirm. Null → normal reply path.
  {
    const { handleOrderIntake } = await import("./orders.server");
    const handled = await handleOrderIntake(db, conv, { eventId: c.eventId, nodeId: eff.nodeId, evalId: c.evalId, executionId: c.executionId, messageId: c.messageId, message: c.message,
      history: c.history, item: c.item, settings: c.settings, intent: c.evaluation.primary_intent, catalogItems: c.catalogItems ?? [], cards: c.guidance?.cards ?? [] });
    if (handled) return handled;
  }
  // Legacy situation selection is a failure fallback only. Successful plans go straight to the writer.
  const gd = c.guidance ?? { cards: [], situations: [] };
  const detected = resolveSituations(c.evaluation.situations ?? [], gd.situations);
  let sel: ReturnType<typeof selectCards> = { cards: [], overridden: [], duplicates: [], unresolved: [] };
  const needs = cleanNeeds(c.evaluation.needs);
  // Prices need an identified item: otherwise ask which one (no borrowed or guessed price).
  const priceGap = priceNeedsItem(needs, conv.item_id, c.catalogItems?.length);

  const path = choosePath({ intent: c.evaluation.primary_intent, needs, dataAlreadyLoaded: false });
  let sources: Source[] = [];
  let dataFailed = false;
  // Two-stage: Stage 1 (index only) → validated requests → real retrieval. Falls back to the previous fixed collection only if Stage 1 fails.
  let twoStage: { data_rounds?: number; version: string; plan: DataPlan | null; rejected: RejectedRequest[]; retrieved: RetrievedData[]; error: string | null; fallback: boolean; engine_cards?: string[]; requested_operations?: string[]; card_checks?: unknown[]; card_gate?: string[] } = { version: REGISTRY_VERSION, plan: null, rejected: [], retrieved: [], error: null, fallback: false };
  let stageCards: GuidanceCard[] = [];
  let stageContext: Record<string, unknown> = {};
  let stageIndex: { ctx: IndexContext; index: unknown } | null = null;
  const askedPhotos = photoAsk ? photoAttachments(c.item, conv.workspace_id) : [];
  try {
    const st = await stageOne(db, conv, { eventId: c.eventId, nodeId: eff.nodeId, message: c.message, history: c.history, cards: gd.cards, situations: gd.situations, items: c.catalogItems ?? [] });
    twoStage = { ...twoStage, plan: st.plan, rejected: st.rejected, retrieved: st.result.retrieved };
    sources = st.result.sources; stageCards = st.result.cards; stageContext = st.result.context; stageIndex = { ctx: st.ctx, index: st.index };
    if (st.result.retrieved.some((r) => r.status === "error" && st.plan.data_requests.find((q) => q.request_id === r.request_id)?.required)) dataFailed = true;
  } catch (e) {
    twoStage.error = (e instanceof Error ? e.message : String(e)).slice(0, 300); twoStage.fallback = true;
    console.error("stage 1 failed, using fixed collection", e);
    sel = selectCards(gd.cards, detected, conv.item_id, [...(c.evaluation.situations ?? []).map((s) => s.name), c.evaluation.message_intent ?? ""].filter(Boolean));
    if (path.path !== "no_data") {
      try { const kinds = sourceKindsFor(path.path, needs); sources = (await collectSources(db, conv, c.item)).filter((x) => kinds.has(x.kind)); }
      catch (e2) { dataFailed = true; console.error("data fetch failed", e2); }
    }
  }
  // No legacy pruning, dedupe or situation gate after a successful Stage-1 request.
  twoStage.engine_cards = sel.cards.map((x) => x.id);
  if (!twoStage.fallback) sel.cards = stageCards;
  const promptGuidance = guidanceForPrompt(sel.cards);
  sources.push(...promptGuidance.map((g): Source => ({ id: `guidance:${g.id}`, kind: "guidance", title: g.title, body: [g.description, g.resolve].filter(Boolean).join("\n") })));
  stageContext["current_item_id"] = conv.item_id;
  let stageRetrieval = [...twoStage.retrieved, ...rejectedAsRetrieved(twoStage.rejected)].map((r) => ({ request_id: r.request_id, source_id: r.source_id, status: r.status, note: r.note, ...(r.status === "ambiguous" ? { candidates: r.content } : {}) }));
  const missingRequired = needs.includes("operation_status");
  const decision = decideReply({ systemAutoReply: c.settings?.auto_reply_enabled ?? false, conversationPaused: live.auto_reply_paused, intent: c.evaluation, sources, providerAvailable: c.providerAvailable, allowNoSources: path.path === "no_data",
    answerableFromCards: sel.cards.length > 0 && (sources.some((x) => x.kind !== "guidance") || replyGuidanceMedia(sel.cards, conv.workspace_id, conv.system).length > 0), requiredMissing: priceGap ? [priceGap] : twoStage.plan?.clarification_required && twoStage.plan.missing.length ? twoStage.plan.missing : [] });
  let gDecision = validateDecision({ action: "reply" }, { unresolved: sel.unresolved.length, dataFailed, missingRequired: false });
  // Follow-up settings may turn conflict/missing-data handovers into "held for review" (never sent, no handover).
  const fu = cleanFollowup((c.settings as { followup_settings?: unknown } | null)?.followup_settings);
  const softHold = gDecision.action === "handoff" && ((sel.unresolved.length > 0 && !fu.handoff_on_conflict) || (sel.unresolved.length === 0 && dataFailed && !fu.handoff_on_missing_data));
  if (softHold) { decision.generate = false; decision.mode = "held"; decision.holdReason = `${gDecision.reason} — محجوز للمراجعة`; gDecision = { action: "ask_info", reason: decision.holdReason }; }
  else if (gDecision.action === "handoff") { decision.generate = false; decision.mode = "human"; decision.holdReason = gDecision.reason; }
  let body = "";
  let used: Source[] = [];
  let mode = decision.mode;
  let hold = decision.holdReason;
  let handoffNotice = "";
  let conflictAlert: Awaited<ReturnType<typeof import("@/core/ai/lovable.server").writeReply>>["conflict_alert"] = null;
  if (decision.generate) {
    const { writeReply: rawWrite } = await import("@/core/ai/lovable.server");
    const writeReply = (args: Parameters<typeof rawWrite>[0], tag: string) => billedAiCall(scope,
      { operation: "ai_reply_call", key: `${c.eventId}:${eff.nodeId}:${tag}`, reference: c.eventId, estInputTokens: estimateInputTokens(JSON.stringify(args).length + 6000) },
      () => rawWrite(args), (r) => r.usage);
    let w: Awaited<ReturnType<typeof rawWrite>>;
    let writeArgs: Parameters<typeof rawWrite>[0] = { system: conv.system, message: c.message, history: c.history, intent: c.evaluation.primary_intent ?? "", sources, clarify: decision.clarify ? { missing: priceGap ? [priceGap] : c.evaluation.missing_info } : null, guidance: promptGuidance, style: c.settings ? { tone: c.settings.ai_tone, dialect: c.settings.ai_language, instructions: c.settings.ai_instructions } : null, retrieval: stageRetrieval, context: { ...stageContext, photos_attached: askedPhotos.length > 0 && !decision.clarify }, ...(stageIndex ? { index: stageIndex.index, canRequestMore: true } : { canRequestMore: false }) };
    try {
      w = await writeReply(writeArgs, "reply");
      // The AI may ask for more data after reading the first results: fetch it complete and call it again, until it decides.
      for (let round = 1; stageIndex && w.more_data.length && round <= MAX_DATA_ROUNDS; round++) {
        await recordAiUsage(scope, "reply", c.eventId, `${c.eventId}:${eff.nodeId}:${round === 1 ? "reply" : `reply-${round - 1}`}`, w.usage);
        const more = await fetchMore(db, conv, stageIndex.ctx, w.more_data, gd, round);
        twoStage.retrieved.push(...more.retrieved); twoStage.rejected.push(...more.rejected);
        sources.push(...more.sources.filter((x) => !sources.some((y) => y.id === x.id)));
        for (const card of more.cards) if (!sel.cards.some((x) => x.id === card.id) && !stageCards.some((x) => x.id === card.id)) stageCards.push(card);
        if (!twoStage.fallback) sel.cards = stageCards;
        stageContext = { ...stageContext, ...more.context };
        stageRetrieval = [...stageRetrieval, ...more.retrieved, ...rejectedAsRetrieved(more.rejected)].map((r) => ({ request_id: r.request_id, source_id: r.source_id, status: r.status, note: r.note, ...(r.status === "ambiguous" ? { candidates: "content" in r ? r.content : null } : {}) }));
        writeArgs = { ...writeArgs, sources, guidance: guidanceForPrompt(sel.cards), retrieval: stageRetrieval, context: { ...writeArgs.context, ...more.context }, canRequestMore: round < MAX_DATA_ROUNDS };
        w = await writeReply(writeArgs, `reply-${round}`);
        twoStage.data_rounds = round;
      }
    }
    catch (e) {
      // Unfunded or failed AI call: no fabricated reply; hand over to a human with a clear reason.
      const reason = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      if (!live.auto_reply_paused) must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id));
      const row = must(await db.from("reply_drafts").insert({ ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
        node_id: eff.nodeId, origin: "engine", mode: "human", body: "", sources: j([]), hold_reason: reason, status: draftStatus("human"), attachments: j([]) }).select("id").single());
      return row.id;
    }
    await recordAiUsage(scope, "reply", c.eventId, `${c.eventId}:${eff.nodeId}:${twoStage.data_rounds ? `reply-${twoStage.data_rounds}` : "reply"}`, w.usage);
    // The AI owns understanding and wording: the system never rewrites or re-reviews its reply.
    conflictAlert = w.conflict_alert;
    if (conflictAlert) { w.action = "handoff"; w.reason = conflictAlert.reason; }
    used = filterCited(sources, w.cited);
    body = w.reply;
    if (w.requested_operations.length) twoStage.requested_operations = w.requested_operations;
    twoStage.card_checks = w.card_checks;
    gDecision = validateDecision({ action: w.action, reason: w.reason }, { unresolved: 0, dataFailed: false, missingRequired: false });
    if (gDecision.action === "handoff") { mode = "human"; hold = gDecision.reason; handoffNotice = w.reply.trim(); body = ""; }
    else if (!w.reply) { mode = "held"; hold = w.missing.length ? `معلومات ناقصة: ${w.missing.join("، ")}` : "تعذر صياغة رد"; }
    else if (decision.clarify) hold = `سؤال استيضاحي — ${decision.clarifyReason ?? ""}`.slice(0, 500);
    if (body && mode !== "held") {
      // The AI owns the wording and the decision: the system sends what it wrote (no content re-review).
      const offered = allowedReplySources(sources);
      if (!used.length) { const nums = new Set(numbersIn(body)); used = offered.filter((s) => numbersIn(s.body).some((n) => nums.has(n))); }
    }
  }
  let paused = false;
  if (gDecision.action === "handoff" && !live.auto_reply_paused) {
    must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id));
    paused = true;
  }
  const gl = await db.from("guidance_decisions").insert({
    ...scope, conversation_id: conv.id, event_id: c.eventId, path: path.path, path_reason: path.reason,
    general_intent: c.evaluation.general_intent ?? null, message_intent: c.evaluation.message_intent ?? null,
    card_ids: sel.cards.map((x) => x.id), data_needed: j(needs),
    data_status: j({ two_stage: twoStage, failed: dataFailed, missingRequired, sources: sources.length, overridden: sel.overridden, duplicates: sel.duplicates, unresolved: sel.unresolved, detected, item_id: conv.item_id, price_gap: priceGap, conflict_alert: conflictAlert }),
    decision: j({ action: gDecision.action, reason: gDecision.reason, mode }),
  });
  if (gl.error) console.error("guidance decision log failed", gl.error.message);
  const row = must(await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
    node_id: eff.nodeId, origin: "engine", mode, body, sources: j(used.map((s) => ({ id: s.id, kind: s.kind, title: s.title }))), hold_reason: hold,
    status: draftStatus(mode), attachments: j(body && !decision.clarify && gDecision.action === "reply" && (mode === "auto" || mode === "review") ? dedupeMedia([...replyGuidanceMedia(twoStage.fallback ? sel.cards.filter((x) => x.situation_ids.length > 0 || used.some((u) => u.id === `guidance:${x.id}`)) : sel.cards, conv.workspace_id, conv.system), ...askedPhotos]) : []),
  }).select("id").single());
  // AI pause order: the pause succeeded above, now its message to the customer (separate draft; the held one stays for learning).
  if (handoffNotice && (paused || live.auto_reply_paused) && gDecision.action === "handoff") {
    const nmode = c.settings?.auto_reply_enabled ? "auto" : "review";
    const notice = must(await db.from("reply_drafts").insert({
      ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
      node_id: handoffNoticeNode(eff.nodeId), origin: "engine", mode: nmode, body: handoffNotice, sources: j([]), hold_reason: "رسالة التحويل لخدمة العملاء",
      status: draftStatus(nmode), attachments: j([]),
    }).select("id").single());
    return notice.id;
  }
  return row.id;
}

/** Extra data rounds the writer may request before its final decision. */
const MAX_DATA_ROUNDS = 3;
/** Validates and fetches the writer's extra requests with the same registry rules as Stage 1; results come back complete. */
async function fetchMore(db: DB, conv: Conv, ctx: IndexContext, requests: unknown[], gd: { cards: GuidanceCard[]; situations: Situation[] }, round: number) {
  const { retrieve } = await import("./retrieval.server");
  const raw = { data_requests: requests.map((r, i) => ({ ...(r && typeof r === "object" ? r as Record<string, unknown> : {}), request_id: `more${round}_${i + 1}` })) };
  const { plan, rejected } = validatePlan(raw, ctx);
  const result = await retrieve(db, conv, plan, { cards: gd.cards as unknown as Database["public"]["Tables"]["guidance_cards"]["Row"][], situations: gd.situations, customFields: ctx.customFields });
  return { ...result, rejected };
}

/** Stage 1 + retrieval. Builds this account's index context (ids/definitions only), plans, validates, then fetches.
 * Billed like every AI call; throws on provider failure so the caller can fall back. */
async function stageOne(db: DB, conv: Conv, a: { eventId: string; nodeId: string; message: string; history: { direction: string; body: string }[]; cards: GuidanceCard[]; situations: Situation[]; items: { id: string; name: string }[] }) {
  const { planData } = await import("@/core/ai/lovable.server");
  const { retrieve } = await import("./retrieval.server");
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const ctx = await loadIndexContext(db, conv, a.items, a.cards, a.situations);
  const args = { system: conv.system, message: a.message, history: a.history, index: buildStageOneIndex(ctx), currentItemId: conv.item_id, hasCustomer: ctx.hasCustomer };
  const out = await billedAiCall(scope, { operation: "ai_reply_call", key: `${a.eventId}:${a.nodeId}:plan`, reference: a.eventId, estInputTokens: estimateInputTokens(JSON.stringify(args).length + 3000) },
    () => planData(args), (r) => r.usage);
  await recordAiUsage(scope, "reply", a.eventId, `${a.eventId}:${a.nodeId}:plan`, out.usage);
  const { plan, rejected } = validatePlan(out.raw, ctx);
  if (rejected.length) console.warn("stage 1 rejected requests", rejected);
  const result = await retrieve(db, conv, plan, { cards: a.cards as unknown as Database["public"]["Tables"]["guidance_cards"]["Row"][], situations: a.situations, customFields: ctx.customFields });
  return { plan, rejected, result, ctx, index: args.index };
}

const OFFER_TYPES = [
  { key: "order_addon", name: "بيع مكمل على الطلب الحالي", category: "cross_sell" },
  { key: "separate_sale", name: "بيع إضافي منفصل", category: "other" },
  { key: "upgrade", name: "ترقية (خدمات)", category: "up_sell" },
] as const;
/** Index context for one conversation: ids and definitions of this workspace+system only (no stored values). */
export async function loadIndexContext(db: DB, conv: Pick<Conv, "workspace_id" | "system" | "customer_id">, items: { id: string; name: string }[], cards: GuidanceCard[], situations: Situation[]): Promise<IndexContext> {
  const ws = conv.workspace_id, sys = conv.system;
  const [vars, fields, offers, pols, offCards, rates] = await Promise.all([
    db.from("item_variants").select("id, item_id, name, option_type, status").eq("workspace_id", ws).eq("system", sys).order("sort_order").limit(500),
    db.from("data_fields").select("id, scope, field_key, label, description, data_type, active").eq("workspace_id", ws).eq("system", sys).order("sort_order").limit(300),
    db.from("product_recommendations").select("id, name, offer_type, item_id, active").eq("workspace_id", ws).eq("system", sys),
    db.from("account_policies").select("policy_key, title, active").eq("workspace_id", ws).eq("system", sys),
    db.from("guidance_cards").select("id").eq("workspace_id", ws).eq("system", sys).eq("status", "inactive").limit(200),
    db.from("shipping_rates").select("id").eq("workspace_id", ws).eq("system", sys).limit(1),
  ]);
  for (const q of [vars, fields, offers, pols, offCards, rates]) if (q.error) throw new Error(q.error.message);
  const itemIds = new Set(items.map((i) => i.id));
  const liveOffers = (offers.data ?? []).filter((o) => o.active && (!o.item_id || itemIds.has(o.item_id)));
  const cardComponents = (c: GuidanceCard) => ([["instructions", c.description], ["do_instructions", c.description], ["dont_instructions", c.dont_text], ["activation_conditions", c.title], ["resolution_steps", c.resolve_text], ["conflict_rules", c.resolve_text]] as const).filter(([, v]) => v && String(v).trim()).map(([k]) => k);
  return {
    system: sys,
    items,
    variants: (vars.data ?? []).map((v) => ({ id: v.id, item_id: v.item_id, name: v.name, option_type: v.option_type, active: v.status === "active" && itemIds.has(v.item_id) })),
    cards: [
      // Every active card is indexed by its real title + its own description (capped), with or without situation_ids.
      ...cards.map((c) => ({ id: c.id, title: c.title?.trim() || null, description: c.description?.trim() ? c.description.trim().slice(0, 300) : null, kind: "intent", item_ids: c.item_ids, priority: 0, active: c.status == null || c.status === "active", components: cardComponents(c),
        situations: c.situation_ids.map((sid) => situations.find((x) => x.id === sid)?.name).filter(Boolean) as string[] })),
      ...(offCards.data ?? []).map((c) => ({ id: c.id, title: null, description: null, kind: "intent", item_ids: [], situations: [], priority: 0, active: false, components: [] })),
    ],
    customFields: (fields.data ?? []).map((f) => ({ id: f.id, scope: f.scope as "item" | "variant" | "offer", key: f.field_key, label: f.label, description: f.description, data_type: f.data_type, active: f.active })),
    recTypes: OFFER_TYPES.filter((t) => t.key !== "upgrade" || sys === "services").map((t) => ({ key: t.key, name: t.name, description: null, category: t.category, use_cases: null, active: true,
      item_ids: [...new Set(liveOffers.filter((o) => o.offer_type === t.key).flatMap((o) => (o.item_id ? [o.item_id] : [...itemIds])))] })),
    offers: (offers.data ?? []).map((o) => ({ id: o.id, name: o.name, type_key: o.offer_type, base_item_id: o.item_id ?? "", active: liveOffers.some((l) => l.id === o.id) })),
    // Shipping prices make the shipping policy available even before its text is written.
    policies: [...(pols.data ?? []).map((p) => ({ key: p.policy_key, title: p.title, active: p.active })),
      ...((rates.data ?? []).length && !(pols.data ?? []).some((p) => p.policy_key === "shipping_and_return_policy") ? [{ key: "shipping_and_return_policy", active: true }] : [])],
    hasCustomer: !!conv.customer_id,
  };
}

/** Human intervention: pause, store manual reply + context, record a learning case for review. */
export async function manualReply(db: DB, userId: string, a: { conversationId: string; body: string; reason: string | null; attachments?: Json }) {
  const conv = must(await db.from("conversations").select("*").eq("id", a.conversationId).maybeSingle());
  if (!conv) throw new Error("المحادثة غير موجودة");
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  // The owner took over: never auto-resume this pause (clears a follow-up pause reason).
  if (!conv.auto_reply_paused || conv.status !== "needs_human" || conv.pause_reason)
    must(await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human", pause_reason: null }).eq("id", conv.id));
  const [ev, exec, lastIn] = await Promise.all([
    db.from("intent_evaluations").select("id, primary_intent").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("workflow_executions").select("id, current_node, flows(name)").eq("conversation_id", conv.id).in("status", ["running", "waiting", "paused"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("messages").select("id, body").eq("conversation_id", conv.id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (exec.data) must(await db.from("workflow_executions").update({ status: "paused" }).eq("id", exec.data.id));
  const draft = must(await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: lastIn.data?.id ?? null, intent_evaluation_id: ev.data?.id ?? null,
    execution_id: exec.data?.id ?? null, node_id: exec.data?.current_node ?? null, origin: "manual", mode: "human",
    body: a.body, status: "approved", created_by: userId, hold_reason: a.reason, attachments: a.attachments ?? [],
  }).select("id").single());
  let learningId: string | null = null;
  if (conv.item_id) {
    const ctx = must(await db.from("messages").select("direction, body").eq("conversation_id", conv.id).neq("direction", "note").order("created_at", { ascending: false }).limit(6));
    const lc = must(await db.from("learning_cases").insert({
      ...scope, item_id: conv.item_id, conversation_id: conv.id, customer_message: lastIn.data?.body ?? null,
      context: ctx.reverse().map((m) => `${m.direction === "inbound" ? "العميل" : "النشاط"}: ${m.body}`).join("\n") || null,
      manual_reply: a.body, estimated_intent: ev.data?.primary_intent ?? null, intent_evaluation_id: ev.data?.id ?? null,
      flow_label: (exec.data?.flows as { name: string } | null)?.name ?? null, stage: exec.data?.current_node ?? null,
      outcome: "تدخل بشري", human_reason: a.reason, review_status: "pending",
    }).select("id").single());
    learningId = lc.id;
  }
  return { draftId: draft.id, learningId };
}

/** Resume automation only on explicit user choice. */
export async function resumeAuto(db: DB, userId: string, conversationId: string) {
  must(await db.from("conversations").update({ auto_reply_paused: false, status: "open" }).eq("id", conversationId));
  must(await db.from("workflow_executions").update({ status: "waiting" }).eq("conversation_id", conversationId).eq("status", "paused"));
  return { ok: true, userId };
}

/** User correction of an estimated intent. Append-only; never rewrites the evaluation or approved knowledge. */
export async function reviewIntent(db: DB, userId: string, a: { evaluationId: string; correctedIntent: string; note: string | null }) {
  const ev = must(await db.from("intent_evaluations").select("id, workspace_id, system, conversation_id, primary_intent").eq("id", a.evaluationId).maybeSingle());
  if (!ev) throw new Error("التقييم غير موجود أو لا تملك صلاحية الوصول");
  const { normalizeIntent } = await import("@/core/intent");
  const corrected = normalizeIntent(ev.system, a.correctedIntent);
  if (!corrected) throw new Error("النية غير معروفة لهذا النظام");
  const lc = (await db.from("learning_cases").select("id").eq("intent_evaluation_id", ev.id).limit(1)).data?.[0] ?? null;
  const row = must(await db.from("intent_reviews").insert({
    workspace_id: ev.workspace_id, system: ev.system, conversation_id: ev.conversation_id, evaluation_id: ev.id,
    learning_case_id: lc?.id ?? null, estimated_intent: ev.primary_intent, corrected_intent: corrected, note: a.note, reviewer_id: userId,
  }).select("id").single());
  return { reviewId: row.id, learningCaseId: lc?.id ?? null };
}

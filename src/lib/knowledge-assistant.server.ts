// Knowledge-development assistant (server-only). Runs as the signed-in owner/admin (RLS applies to every read/write).
// Loop: index (ids/titles only) → AI asks by id → server validates + retrieves only those fields → AI answers with
// proposals → proposals stored pending approval. Official tables change only via knowledge_apply_proposal.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  buildKnowledgeIndex, validateNeeds, validateProposal, parseStep, baseSnapshot, heldDraftTopic, conflictTopic,
  MAX_ROUNDS, type IndexEntry, type KnowledgeType, type OperationalTopic,
} from "@/core/knowledge";

type DB = SupabaseClient<Database>;
const any = (db: DB) => db as unknown as { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => any };
function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export async function scopeOf(db: DB, userId: string, workspaceId: string) {
  const ws = must(await db.from("workspaces").select("id, system").eq("id", workspaceId).maybeSingle());
  if (!ws) throw new Error("مساحة العمل غير موجودة");
  const role = await db.rpc("has_workspace_role", { _ws: workspaceId, _user: userId, _roles: ["owner", "admin"] });
  if (role.error || !role.data) throw new Error("مساعد المعرفة متاح لمالك المتجر أو المدير فقط");
  return { workspaceId, system: ws.system as "ecommerce" | "services" };
}

/** Stage-1 entries: every guidance card and policy of this store (titles + ids only). */
export async function loadIndexEntries(db: DB, ws: string, system: string): Promise<IndexEntry[]> {
  const [g, p] = await Promise.all([
    db.from("guidance_cards").select("id, title, status").eq("workspace_id", ws).eq("system", system as never).neq("status", "archived").limit(300),
    any(db).from("account_policies").select("id, title, policy_key").eq("workspace_id", ws).eq("system", system).limit(20),
  ]);
  return [
    ...(must(g) ?? []).map((c) => ({ source_type: "guidance" as const, source_id: c.id, title: c.title || "(بطاقة بدون عنوان)" })),
    ...(must(p) as { id: string; title: string; policy_key: string }[]).map((x) => ({ source_type: "policy" as const, source_id: x.id, title: x.title || x.policy_key })),
  ];
}

async function officialRow(db: DB, type: KnowledgeType, id: string): Promise<Record<string, unknown> | null> {
  const r = await any(db).rpc("knowledge_row", { _type: type, _id: id });
  if (r.error) throw new Error(r.error.message);
  return (r.data as Record<string, unknown> | null) ?? null;
}

export interface StepRunner { (input: unknown): Promise<unknown> }

/** Core loop, I/O injected so it is testable. Returns the assistant reply + stored proposal ids. */
export async function runAssistantTurn(db: DB, scope: { workspaceId: string; system: "ecommerce" | "services" }, threadId: string, ownerText: string, step: StepRunner) {
  const { workspaceId: ws, system } = scope;
  const thread = must(await any(db).from("knowledge_threads").select("id, context").eq("id", threadId).eq("workspace_id", ws).maybeSingle()) as { id: string; context: Record<string, unknown> } | null;
  if (!thread) throw new Error("المحادثة غير موجودة");
  const history = (must(await any(db).from("knowledge_messages").select("role, body").eq("thread_id", threadId).order("created_at", { ascending: false }).limit(20)) as { role: string; body: string }[]).reverse();
  const index = buildKnowledgeIndex(await loadIndexEntries(db, ws, system));
  const retrieved: { source_type: string; source_id: string; data: Record<string, unknown> }[] = [];
  const rejected: string[] = [];
  const log: { round: number; requested: unknown; accepted: number; rejected: string[] }[] = [];
  let answer: { message: string; proposals: unknown[] } | null = null;

  for (let round = 1; round <= MAX_ROUNDS && !answer; round++) {
    const raw = await step({ account_type: system, owner_message: ownerText, conversation: history, topic: thread.context, index, retrieved, rejected, round, final_round: round === MAX_ROUNDS });
    const s = parseStep(raw);
    if (s.kind === "answer") { answer = s; break; }
    const v = validateNeeds(s.needs, index);
    rejected.push(...v.rejected);
    for (const n of v.accepted) {
      if (retrieved.some((r) => r.source_id === n.source_id)) continue;
      const row = await officialRow(db, n.source_type, n.source_id);
      if (row) retrieved.push({ source_type: n.source_type, source_id: n.source_id, data: Object.fromEntries(n.fields.filter((f) => f in row).map((f) => [f, row[f]])) });
    }
    log.push({ round, requested: s.needs, accepted: v.accepted.length, rejected: v.rejected });
  }
  if (!answer) answer = { message: "محتاج توضيح بسيط عشان أقدر أكمل، ممكن تقولّي أكتر؟", proposals: [] };

  const proposalIds: string[] = []; const dropped: string[] = [];
  for (const p of answer.proposals) {
    const v = validateProposal(p, index, system);
    if (!v.ok) { dropped.push(v.error); continue; }
    const pr = v.proposal;
    const current = pr.record_id ? await officialRow(db, pr.source_type, pr.record_id) : null;
    const ins = must(await any(db).from("knowledge_proposals").insert({
      workspace_id: ws, system, action_type: pr.action_type, target_source_type: pr.source_type, target_record_id: pr.record_id,
      base_snapshot: baseSnapshot(current, pr.payload), proposed_payload: pr.payload, facts: pr.facts,
      reason_context: pr.reason, impact: pr.impact, thread_id: threadId, status: "pending_approval",
    }).select("id").single()) as { id: string };
    proposalIds.push(ins.id);
  }
  let message = answer.message;
  if (proposalIds.length) message += `\n\nجهزت ${proposalIds.length === 1 ? "مقترح" : `${proposalIds.length} مقترحات`} مستنيين مراجعتك في «مركز مراجعة المعرفة». مفيش حاجة هتتغير عند العملاء غير بعد ما تعتمد.`;
  return { message, proposalIds, meta: { two_stage: log, rejected, dropped, retrieved_ids: retrieved.map((r) => r.source_id) } };
}

/** Opens one thread per operational topic (unique origin_ref), with the prepared question as its first message. */
export async function syncTopics(db: DB, scope: { workspaceId: string; system: string }, topics: OperationalTopic[]) {
  const { workspaceId: ws, system } = scope;
  if (!topics.length) return 0;
  const existing = new Set((must(await any(db).from("knowledge_threads").select("origin_ref").eq("workspace_id", ws).in("origin_ref", topics.map((t) => t.origin_ref))) as { origin_ref: string }[]).map((t) => t.origin_ref));
  let created = 0;
  for (const t of topics.filter((x) => !existing.has(x.origin_ref))) {
    const r = await any(db).from("knowledge_threads").insert({ workspace_id: ws, system, title: t.title.slice(0, 200), origin: "operational", origin_ref: t.origin_ref, context: t.context }).select("id").single();
    if (r.error) { if (r.error.code === "23505") continue; throw new Error(r.error.message); }
    must(await any(db).from("knowledge_messages").insert({ thread_id: r.data.id, workspace_id: ws, role: "assistant", body: t.question, client_key: `topic:${t.origin_ref}` }).select("id"));
    created++;
  }
  return created;
}

/** Real operational signals: held unanswered customer questions and recorded information conflicts. */
export async function collectTopics(db: DB, ws: string, system: string): Promise<OperationalTopic[]> {
  const [drafts, conflicts] = await Promise.all([
    db.from("reply_drafts").select("id, hold_reason, messages(body), conversations!inner(is_test, catalog_items(name))").eq("workspace_id", ws).eq("system", system as never).eq("status", "draft").eq("mode", "held").eq("conversations.is_test", false).order("created_at", { ascending: false }).limit(20),
    db.from("guidance_decisions").select("id, message_intent, data_status").eq("workspace_id", ws).eq("system", system as never).not("data_status->conflict_alert", "is", null).order("created_at", { ascending: false }).limit(20),
  ]);
  const out: OperationalTopic[] = [];
  for (const d of (drafts.data ?? []) as unknown as { id: string; hold_reason: string | null; messages: { body: string | null } | null; conversations: { catalog_items: { name: string } | null } | null }[]) {
    const q = d.messages?.body?.trim(); if (q) out.push(heldDraftTopic({ id: d.id, question: q, reason: d.hold_reason, itemName: d.conversations?.catalog_items?.name ?? null }));
  }
  for (const c of (conflicts.data ?? []) as { id: string; message_intent: string | null; data_status: { conflict_alert?: { detected?: boolean; reply_a?: string; reply_b?: string } } }[]) {
    const a = c.data_status?.conflict_alert;
    if (a?.detected && a.reply_a && a.reply_b) out.push(conflictTopic({ id: c.id, question: c.message_intent ?? "", a: a.reply_a, b: a.reply_b }));
  }
  return out;
}

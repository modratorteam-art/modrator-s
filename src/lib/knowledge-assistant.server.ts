// Knowledge-development assistant (server-only). Runs as the signed-in owner/admin (RLS applies to every read/write).
// Loop: index (ids/titles only) → AI asks by id → server validates + retrieves only those fields → AI answers with
// proposals → proposals stored pending approval. Official tables change only via knowledge_apply_proposal.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  buildKnowledgeIndex, validateNeeds, validateProposal, parseStep, baseSnapshot, topicsFromSignals,
  MAX_ROUNDS, isNoOpProposal, checkedFirst, type IndexEntry, type KnowledgeType, type OperationalTopic,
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
  const sel = (t: string, cols: string) => any(db).from(t).select(cols).eq("workspace_id", ws).eq("system", system).limit(300);
  const [g, p, it, va, sh, of, fi] = await Promise.all([
    db.from("guidance_cards").select("id, title, status").eq("workspace_id", ws).eq("system", system as never).neq("status", "archived").limit(300),
    any(db).from("account_policies").select("id, title, policy_key").eq("workspace_id", ws).eq("system", system).limit(20),
    sel("catalog_items", "id, name").neq("status", "archived"),
    sel("item_variants", "id, name, catalog_items(name)"),
    sel("shipping_rates", "id, region"),
    sel("product_recommendations", "id, name"),
    sel("data_fields", "id, label, scope"),
  ]);
  const rows = (r: unknown) => (must(r as { data: unknown; error: null }) ?? []) as Record<string, string>[];
  return [
    ...(must(g) ?? []).map((c) => ({ source_type: "guidance" as const, source_id: c.id, title: c.title || "(بطاقة بدون عنوان)" })),
    ...(must(p) as { id: string; title: string; policy_key: string }[]).map((x) => ({ source_type: "policy" as const, source_id: x.id, title: x.title || x.policy_key })),
    ...rows(it).map((x) => ({ source_type: "item" as const, source_id: x["id"]!, title: x["name"] || "(منتج)" })),
    ...rows(va).map((x) => ({ source_type: "variant" as const, source_id: x["id"]!, title: `${(x as any)["catalog_items"]?.name ? `${(x as any)["catalog_items"].name} — ` : ""}${x["name"] || "(متغير)"}` })),
    ...rows(sh).map((x) => ({ source_type: "shipping" as const, source_id: x["id"]!, title: x["region"] || "(منطقة)" })),
    ...rows(of).map((x) => ({ source_type: "offer" as const, source_id: x["id"]!, title: x["name"] || "(عرض)" })),
    ...rows(fi).map((x) => ({ source_type: "field" as const, source_id: x["id"]!, title: `${x["label"]} (${x["scope"]})` })),
  ];
}

async function officialRow(db: DB, type: KnowledgeType, id: string): Promise<Record<string, unknown> | null> {
  const r = await any(db).rpc("knowledge_row", { _type: type, _id: id });
  if (r.error) throw new Error(r.error.message);
  return (r.data as Record<string, unknown> | null) ?? null;
}

/** A product's prices often live on its options (retail/wholesale), so every item read carries them. */
export async function itemOptions(db: DB, itemId: string): Promise<{ id: string; name: string; price: number | null; status: string }[]> {
  const r = await any(db).from("item_variants").select("id, name, option_type, price, stock, notes, status").eq("item_id", itemId).order("sort_order");
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as { id: string; name: string; price: number | null; status: string }[];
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
  // The owner writing again instead of approving in-chat means the still-pending proposal was not accepted.
  must(await any(db).from("knowledge_proposals").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("thread_id", threadId).eq("workspace_id", ws).in("status", ["draft", "pending_approval"]).select("id"));
  // Earlier proposals in this thread (with the owner's decision) so rejected ideas are never re-proposed.
  const prior = (must(await any(db).from("knowledge_proposals").select("action_type, target_source_type, target_record_id, proposed_payload, status").eq("thread_id", threadId).eq("workspace_id", ws).order("created_at", { ascending: false }).limit(15)) ?? []) as Record<string, unknown>[];
  const notices: string[] = [];

  for (let round = 1; round <= MAX_ROUNDS && !answer; round++) {
    const raw = await step({ account_type: system, owner_message: ownerText, conversation: history, topic: thread.context, index, retrieved, rejected, prior_proposals: prior, system_notices: notices, round, final_round: round === MAX_ROUNDS });
    const s = parseStep(raw);
    if (s.kind === "answer") {
      // Enforce index → values → compare before any change; send the AI back to check when it skipped it.
      const unchecked = s.proposals.map((p) => validateProposal(p, index, system)).filter((v) => v.ok && !checkedFirst(v.proposal, index, retrieved));
      if (unchecked.length && round < MAX_ROUNDS) { notices.push("لازم تطلب قيم المصادر الموجودة المرتبطة وتقارنها قبل أي مقترح (needed_sources)، ولو فيه تكرار أو تعارض ارجع لصاحب المتجر من غير مقترح."); continue; }
      // A proposal the server would drop (wrong type, missing fields) goes back to the AI instead of silently vanishing.
      const invalid = s.proposals.map((p) => validateProposal(p, index, system)).flatMap((v) => (v.ok ? [] : [v.error]));
      if (invalid.length && round < MAX_ROUNDS) { notices.push(`المقترح اترفض من النظام: ${invalid.join("، ")}. صلّحه (قواعد التعامل تبقى guidance مش policy) أو اشرح المشكلة لصاحب المتجر، وما تقولش إنك جهزته.`); continue; }
      answer = s; break;
    }
    const v = validateNeeds(s.needs, index);
    rejected.push(...v.rejected);
    for (const n of v.accepted) {
      if (retrieved.some((r) => r.source_id === n.source_id)) continue;
      const row = await officialRow(db, n.source_type, n.source_id);
      if (!row) continue;
      const data: Record<string, unknown> = Object.fromEntries(n.fields.filter((f) => f in row).map((f) => [f, row[f]]));
      if (n.source_type === "item") {
        const opts = await itemOptions(db, n.source_id);
        if (opts.length) { data["price"] = row["price"]; data["price_options"] = opts; data["price_note"] = "سعر المنتج ممكن يكون في price أو في price_options (قطاعي/جملة…). لو price فاضي وفيه price_options بأسعار، يبقى المنتج متسعر، وقول الأسعار دي بالأرقام. كل option ليها id متغير تقدر تعدله."; }
      }
      retrieved.push({ source_type: n.source_type, source_id: n.source_id, data });
    }
    log.push({ round, requested: s.needs, accepted: v.accepted.length, rejected: v.rejected });
  }
  if (!answer) answer = { message: "محتاج توضيح بسيط عشان أقدر أكمل، ممكن تقولّي أكتر؟", proposals: [] };

  const proposalIds: string[] = []; const dropped: string[] = [];
  for (const p of answer.proposals) {
    const v = validateProposal(p, index, system);
    if (!v.ok) { dropped.push(v.error); continue; }
    const pr = v.proposal;
    if (!checkedFirst(pr, index, retrieved)) { dropped.push("مقترح قبل فحص البيانات الموجودة"); continue; }
    const current = pr.record_id ? await officialRow(db, pr.source_type, pr.record_id) : null;
    if (isNoOpProposal(pr, current)) { dropped.push("المقترح مطابق للموجود بالفعل"); continue; }
    const ins = must(await any(db).from("knowledge_proposals").insert({
      workspace_id: ws, system, action_type: pr.action_type, target_source_type: pr.source_type, target_record_id: pr.record_id,
      base_snapshot: baseSnapshot(current, pr.payload), proposed_payload: pr.payload, facts: pr.facts,
      reason_context: pr.reason, impact: pr.impact, thread_id: threadId, status: "pending_approval",
    }).select("id").single()) as { id: string };
    proposalIds.push(ins.id);
  }
  let message = answer.message;
  // Never let the owner believe something was prepared when nothing was stored.
  // Internal check-first drops are a hidden step, not news for the owner; only real problems are shown, once.
  const shown = [...new Set(dropped)].filter((d) => d !== "مقترح قبل فحص البيانات الموجودة");
  if (!proposalIds.length && shown.length) message += `\n\nملحوظة: ما قدرتش أجهز المقترح بسبب: ${shown.join("، ")}.\nقولّي نعدّل إيه ونكمّل.`;
  if (proposalIds.length) message += `\n\nجهزت ${proposalIds.length === 1 ? "مقترح" : `${proposalIds.length} مقترحات`} تحت. لو عجبك اضغط «اعتماد»، ولو لأ قولّي نعدّل إيه.`;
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
    db.from("reply_drafts").select("id, hold_reason, conversation_id, messages(body), conversations!inner(is_test, catalog_items(name))").eq("workspace_id", ws).eq("system", system as never).eq("status", "draft").eq("mode", "held").eq("conversations.is_test", false).order("created_at", { ascending: false }).limit(20),
    db.from("guidance_decisions").select("id, message_intent, data_status").eq("workspace_id", ws).eq("system", system as never).not("data_status->conflict_alert", "is", null).order("created_at", { ascending: false }).limit(20),
  ]);
  if (drafts.error) throw new Error(drafts.error.message);
  if (conflicts.error) throw new Error(conflicts.error.message);
  const rows = (drafts.data ?? []) as unknown as { id: string; hold_reason: string | null; conversation_id: string; messages: { body: string | null } | null; conversations: { catalog_items: { name: string } | null } | null }[];
  // Drafts not linked to a message: use the conversation's latest inbound customer message.
  const missing = [...new Set(rows.filter((d) => !d.messages?.body?.trim()).map((d) => d.conversation_id))];
  const latest = new Map<string, string>();
  if (missing.length) {
    const m = must(await any(db).from("messages").select("conversation_id, body, created_at").eq("workspace_id", ws).eq("direction", "inbound").in("conversation_id", missing).order("created_at", { ascending: false }).limit(200)) as { conversation_id: string; body: string | null }[];
    for (const r of m) if (r.body?.trim() && !latest.has(r.conversation_id)) latest.set(r.conversation_id, r.body);
  }
  return topicsFromSignals(
    rows.map((d) => ({ id: d.id, hold_reason: d.hold_reason, question: d.messages?.body ?? null, fallback: latest.get(d.conversation_id) ?? null, itemName: d.conversations?.catalog_items?.name ?? null })),
    (conflicts.data ?? []) as never,
  );
}

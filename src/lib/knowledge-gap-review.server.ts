// Background review of held replies (server-only). Every held draft is judged once (claimed by a unique
// knowledge_threads.origin_ref `draft:<id>`); only "needs_owner" becomes a visible operational topic,
// every other verdict is stored as a hidden origin="review" thread so it is never asked again.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildKnowledgeIndex } from "@/core/knowledge";
import { runReview, reviewAction, reviewTopic, shouldReview, afterFailure, type ReviewCase, type ReviewResult } from "@/core/knowledge/review";
import { loadIndexEntries, itemOptions } from "./knowledge-assistant.server";

type DB = SupabaseClient<Database>;
const any = (db: DB) => db as unknown as { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => any };
type Scope = { workspaceId: string; system: "ecommerce" | "services" };
export type Step = (input: unknown, key: string) => Promise<unknown>;

export async function reviewHeldDrafts(db: DB, scope: Scope, step: Step, limit = 8) {
  const { workspaceId: ws, system } = scope;
  const dr = await db.from("reply_drafts").select("id, hold_reason, conversation_id, created_at, messages(body), conversations!inner(is_test, catalog_items(name))")
    .eq("workspace_id", ws).eq("system", system).eq("status", "draft").eq("mode", "held").eq("conversations.is_test", false)
    .order("created_at", { ascending: false }).limit(40);
  if (dr.error) throw new Error(dr.error.message);
  const drafts = (dr.data ?? []) as unknown as { id: string; hold_reason: string | null; conversation_id: string; created_at: string; messages: { body: string | null } | null; conversations: { catalog_items: { name: string } | null } | null }[];
  if (!drafts.length) return { reviewed: 0, owner: 0 };
  const th = await any(db).from("knowledge_threads").select("id, origin_ref, status, context").eq("workspace_id", ws).in("origin_ref", drafts.map((d) => `draft:${d.id}`));
  if (th.error) throw new Error(th.error.message);
  const existing = new Map<string, { id: string; status: string; attempts: number }>(
    (th.data as { id: string; origin_ref: string; status: string; context: { attempts?: number } }[]).map((t) => [t.origin_ref, { id: t.id, status: t.status, attempts: t.context?.attempts ?? 0 }]));
  const todo = drafts.filter((d) => shouldReview(existing.get(`draft:${d.id}`) ?? null)).slice(0, limit);
  if (!todo.length) return { reviewed: 0, owner: 0 };

  const convs = [...new Set(todo.map((d) => d.conversation_id))];
  const ms = await any(db).from("messages").select("conversation_id, direction, body, created_at").eq("workspace_id", ws).in("conversation_id", convs).order("created_at", { ascending: false }).limit(400);
  if (ms.error) throw new Error(ms.error.message);
  const msgs = ms.data as { conversation_id: string; direction: string; body: string | null; created_at: string }[];
  const index = buildKnowledgeIndex(await loadIndexEntries(db, ws, system));

  let reviewed = 0, owner = 0;
  for (const d of todo) {
    const ref = `draft:${d.id}`;
    const prev = existing.get(ref) ?? null;
    // Claim first: concurrent sweeps hit the unique index (23505) or the status guard and skip.
    let threadId: string;
    if (!prev) {
      const ins = await any(db).from("knowledge_threads").insert({ workspace_id: ws, system, title: "مراجعة رد معلّق", origin: "review", origin_ref: ref, status: "reviewing", context: { kind: "review", draft_id: d.id, attempts: 0 } }).select("id").single();
      if (ins.error) { if (ins.error.code === "23505") continue; throw new Error(ins.error.message); }
      threadId = ins.data.id;
    } else {
      const up = await any(db).from("knowledge_threads").update({ status: "reviewing" }).eq("id", prev.id).eq("status", "retry").select("id");
      if (up.error) throw new Error(up.error.message);
      if (!up.data?.length) continue;
      threadId = prev.id;
    }
    const conv = msgs.filter((m) => m.conversation_id === d.conversation_id);
    const question = d.messages?.body?.trim() || conv.find((m) => m.direction === "inbound" && m.created_at <= d.created_at && m.body?.trim())?.body?.trim() || "";
    const c: ReviewCase = { draftId: d.id, reason: d.hold_reason, question, itemName: d.conversations?.catalog_items?.name ?? null,
      answeredAfter: conv.some((m) => m.direction === "outbound" && m.created_at > d.created_at) };
    const attempts = (prev?.attempts ?? 0) + 1;
    let r: ReviewResult;
    try {
      const history = conv.filter((m) => m.created_at <= d.created_at).slice(0, 12).reverse().map((m) => ({ d: m.direction, b: (m.body ?? "").slice(0, 400) }));
      let round = 0;
      r = await runReview(c, { account_type: system, conversation: history }, index, {
        step: (input) => step(input, `kreview:${d.id}:${attempts}:${++round}`),
        fetch: async (n) => {
          const row = await any(db).rpc("knowledge_row", { _type: n.source_type, _id: n.source_id });
          if (row.error) throw new Error(row.error.message);
          const data = (row.data as Record<string, unknown> | null) ?? null;
          if (data && n.source_type === "item") { const opts = await itemOptions(db, n.source_id); if (opts.length) data["price_options"] = opts; }
          return data;
        },
      });
    } catch (e) {
      const f = afterFailure(attempts);
      const err = (e instanceof Error ? e.message : String(e)).slice(0, 300);
      await any(db).from("knowledge_threads").update({ status: f.status, context: { kind: "review", draft_id: d.id, attempts, error: err, ...(f.decision ? { review: { decision: f.decision, why: "تعذرت المراجعة" } } : {}) } }).eq("id", threadId);
      continue;
    }
    reviewed++;
    if (reviewAction(r.decision).openTopic) {
      const t = reviewTopic(c, r);
      await any(db).from("knowledge_threads").update({ origin: "operational", status: "open", title: t.title.slice(0, 200), context: { ...t.context, attempts } }).eq("id", threadId);
      await any(db).from("knowledge_messages").insert({ thread_id: threadId, workspace_id: ws, role: "assistant", body: t.question, client_key: `topic:${ref}` });
      owner++;
    } else {
      await any(db).from("knowledge_threads").update({ status: "closed", title: `${reviewAction(r.decision).label}: ${question.slice(0, 50)}`, context: { kind: "review", draft_id: d.id, attempts, review: r } }).eq("id", threadId);
    }
  }
  return { reviewed, owner };
}

/** Cron entry: sweeps every workspace that has held drafts (admin client; each workspace stays isolated). */
export async function reviewAllHeld(db: DB, step: (scope: Scope) => Step, perWorkspace = 5) {
  const r = await db.from("reply_drafts").select("workspace_id, system").eq("status", "draft").eq("mode", "held").order("created_at", { ascending: false }).limit(300);
  if (r.error) throw new Error(r.error.message);
  const seen = new Map<string, Scope>();
  for (const x of r.data ?? []) seen.set(x.workspace_id, { workspaceId: x.workspace_id, system: x.system as Scope["system"] });
  let reviewed = 0, owner = 0;
  for (const s of seen.values()) {
    const o = await reviewHeldDrafts(db, s, step(s), perWorkspace).catch((e) => { console.error("held review failed", s.workspaceId, e instanceof Error ? e.message : e); return { reviewed: 0, owner: 0 }; });
    reviewed += o.reviewed; owner += o.owner;
  }
  return { workspaces: seen.size, reviewed, owner };
}

export function billedReviewStep(scope: Scope): Step {
  return async (input, key) => {
    const { billedAiCall } = await import("./billing.server");
    const { knowledgeReviewStep } = await import("@/core/ai/lovable.server");
    const r = await billedAiCall({ workspace_id: scope.workspaceId, system: scope.system }, { operation: "ai_knowledge_review", key, estInputTokens: Math.ceil(JSON.stringify(input).length / 2) + 800, estOutputTokens: 400 }, () => knowledgeReviewStep(input), (x) => x.usage);
    return r.step;
  };
}

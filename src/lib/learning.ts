// Manual learning: candidates come from held (unanswered) drafts; approval writes to the official source the registry already reads.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { approveLearningCandidate, reuseGuidanceForCandidate } from "./learning.functions";
import { scopeKey, type Scope } from "./scope";
import type { Attachment } from "@/core/media";
import { classifyCandidate, type ConflictChoice, type LearnKind, type LearnSection } from "@/core/learning";
import { isActiveClaim, originalHoldReason } from "@/core/learning/claim";

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export interface Candidate {
  id: string; question: string; section: LearnSection; kind: LearnKind; reason: string; createdAt: string;
  conversationId: string; isTest: boolean; customerId: string | null; customerName: string | null; customerNotes: string | null;
  itemId: string | null; itemName: string | null; holdReason: string | null;
  /** Product attribute the question asks about (e.g. «الحجم»), used to target a form field. */
  attribute: string | null;
  /** The customer's literal message; `question` is the context-aware need when the intent engine produced one. */
  rawMessage: string;
}

type Row = {
  id: string; hold_reason: string | null; created_at: string; conversation_id: string; messages: { body: string | null } | null; intent_evaluations: { message_intent: string | null } | null;
  conversations: { is_test: boolean; customer_id: string | null; item_id: string | null; customers: { name: string | null; notes: string | null } | null; catalog_items: { name: string } | null } | null;
};

/** Context-aware need from the intent engine when it is a real sentence; otherwise the literal message. */
export function contextualQuestion(raw: string, need: string | null | undefined): string {
  const n = need?.trim();
  return n && n.length >= 8 ? n : raw;
}

export const learningQuery = (s: Scope) => queryOptions({
  queryKey: ["learning", ...scopeKey(s)],
  queryFn: async (): Promise<Candidate[]> => {
    const rows = must(await supabase.from("reply_drafts")
      .select("id, hold_reason, created_at, conversation_id, messages(body), intent_evaluations(message_intent), conversations!inner(is_test, customer_id, item_id, customers(name, notes), catalog_items(name))")
      .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("origin", "engine").in("mode", ["held", "human"]).eq("status", "draft").not("message_id", "is", null)
      .order("created_at", { ascending: false }).limit(200)) as unknown as Row[];
    // Only real customer questions: system reminders (no inbound message/text) are never learning candidates.
    // Cards being approved (here or in the background on the server) stay hidden until that finishes.
    const now = new Date();
    return rows.filter((r) => r.messages?.body?.trim() && !approving.has(r.id) && !isActiveClaim(r.hold_reason, now)).map((r) => {
      const rawMessage = r.messages!.body!.trim();
      const question = contextualQuestion(rawMessage, r.intent_evaluations?.message_intent);
      const c = classifyCandidate({ question: rawMessage, itemId: r.conversations?.item_id ?? null });
      return {
        id: r.id, question, rawMessage, ...c, createdAt: r.created_at, conversationId: r.conversation_id,
        isTest: !!r.conversations?.is_test, customerId: r.conversations?.customer_id ?? null, customerName: r.conversations?.customers?.name ?? null,
        customerNotes: r.conversations?.customers?.notes ?? null, itemId: r.conversations?.item_id ?? null, itemName: r.conversations?.catalog_items?.name ?? null, holdReason: originalHoldReason(r.hold_reason),
      };
    });
  },
});

export interface ApproveInput {
  candidate: Candidate; section: LearnSection; title: string; body: string;
  dontText?: string | null | undefined; itemIds?: string[] | null | undefined;
  itemId?: string | null | undefined; variantId?: string | null | undefined; choice?: ConflictChoice | undefined;
  /** When set, the answer is stored as this item form field's value (the registry exposes it to the AI by name). */
  fieldId?: string | null | undefined;
  conditions?: string | null | undefined; resolution?: string | null | undefined;
  media?: Attachment[] | null | undefined;
}

/** Existing official value for the target, so conflicts are shown and never overwritten silently. */
export async function findExisting(s: Scope, v: Omit<ApproveInput, "choice" | "candidate"> & { customerId?: string | null }): Promise<{ id: string; value: string } | null> {
  const t = v.title.trim();
  if (v.section === "product" && v.itemId && v.fieldId) {
    const r = (must(await supabase.from("item_field_values").select("id, value").eq("workspace_id", s.workspaceId).eq("item_id", v.itemId).eq("field_id", v.fieldId).limit(1))) ?? [];
    return r[0]?.value ? { id: r[0].id, value: r[0].value } : null;
  }
  if (v.section === "product" && v.itemId) {
    const r = (must(await supabase.from("item_knowledge").select("id, body").eq("workspace_id", s.workspaceId).eq("item_id", v.itemId).eq("title", t).limit(1))) ?? [];
    return r[0] ? { id: r[0].id, value: r[0].body } : null;
  }
  if (v.section === "variant" && v.variantId) {
    const r = (must(await supabase.from("item_variants").select("id, notes").eq("workspace_id", s.workspaceId).eq("id", v.variantId).limit(1))) ?? [];
    return r[0]?.notes ? { id: r[0].id, value: r[0].notes } : null;
  }
  if (v.section === "customer" && v.customerId) {
    const r = (must(await supabase.from("customers").select("id, notes").eq("workspace_id", s.workspaceId).eq("id", v.customerId).limit(1))) ?? [];
    return r[0]?.notes ? { id: r[0].id, value: r[0].notes } : null;
  }
  if (v.section === "general" || v.section === "order") {
    const r = (must(await supabase.from("workspace_knowledge").select("id, body").eq("workspace_id", s.workspaceId).eq("system", s.system).eq("title", t).limit(1))) ?? [];
    return r[0] ? { id: r[0].id, value: r[0].body } : null;
  }
  return null;
}

async function closeCandidate(s: Scope, id: string) {
  must(await supabase.from("reply_drafts").update({ status: "cancelled" }).eq("id", id).eq("workspace_id", s.workspaceId).eq("status", "draft").select("id"));
}

export type ApproveOutcome =
  | { status: "queued" }
  | { status: "conflict"; existing: string; fieldId: string | null }
  | { status: "done"; fieldCreated: { id: string; label: string } | null; delivered: boolean; resumed: boolean; deliveryError: string | null; target: { kind: string; fieldLabel?: string }; guidanceCardId: string | null; plan?: "send" | "skip" | "reprocess" };

/** Approvals accepted in this tab and not finished yet: hidden from every list right away. */
const approving = new Set<string>();
let approvalChain: Promise<unknown> = Promise.resolve();

/** Hides the card at once and runs its approval behind the scenes, one card after another, so the owner can move
 *  straight to the next card. Callbacks only show messages; on failure the card returns to the list by itself. */
export function useApprovalQueue() {
  const qc = useQueryClient();
  return <T,>(draftId: string, run: () => Promise<T>, done: (r: T) => void, failed: (e: Error) => void) => {
    approving.add(draftId);
    const drop = (old: unknown) => Array.isArray(old) ? old.filter((x: { id?: string }) => x?.id !== draftId) : old;
    qc.setQueriesData({ queryKey: ["learning"] }, drop);
    qc.setQueriesData({ queryKey: ["unanswered"] }, drop);
    approvalChain = approvalChain.then(run).then(done, (e: unknown) => failed(e instanceof Error ? e : new Error(String(e))))
      .finally(() => { approving.delete(draftId); void qc.invalidateQueries(); });
  };
}

/** Answer with an existing guidance card (optionally edited in place): the AI phrases its instruction, no new card is created. */
export function useReuseGuidance(_s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(reuseGuidanceForCandidate);
  return useMutation({
    mutationFn: async (v: { draftId: string; cardId: string; edits?: { description: string; dont_text: string; item_ids: string[]; do_media?: Attachment[] } | null }) => await fn({ data: v }) as ApproveOutcome,
    onSuccess: () => qc.invalidateQueries(),
  });
}

/** One click runs the whole server pipeline: save → internal AI field check → create field → send reply → resume auto replies. */
export function useApproveCandidate(_s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(approveLearningCandidate);
  return useMutation({
    mutationFn: async (v: ApproveInput): Promise<ApproveOutcome> => {
      if (v.section === "guidance") throw new Error("قسم التوجيه يُعتمد ببطاقة توجيه");
      return await fn({ data: { draftId: v.candidate.id, section: v.section, title: v.title, body: v.body, itemId: v.itemId ?? null, variantId: v.variantId ?? null, fieldId: v.fieldId ?? null, choice: v.choice ?? null, conditions: v.conditions ?? null, resolution: v.resolution ?? null, dontText: v.dontText ?? null, itemIds: v.itemIds ?? null, media: v.media ?? null } }) as ApproveOutcome;
    },
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useRejectCandidate(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => closeCandidate(s, id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["learning"] }); qc.invalidateQueries({ queryKey: ["unanswered"] }); },
  });
}
export { closeCandidate };

/** Permanently removes a pending learning question (owner/admin). */
export function useDeleteCandidate(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = must(await supabase.from("reply_drafts").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["learning"] }); qc.invalidateQueries({ queryKey: ["unanswered"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); },
  });
}

/** Find the active item form field matching an attribute label («الحجم» ≈ «حجم المنتج»). */
export function matchField<F extends { id: string; label: string; scope: string; active: boolean }>(fields: F[], attribute: string | null): F | null {
  if (!attribute) return null;
  const core = attribute.replace(/^ال/, "");
  return fields.find((f) => f.scope === "item" && f.active && f.label.includes(core)) ?? null;
}

export const itemVariantsQuery = (s: Scope, itemId: string | null) => queryOptions({
  queryKey: ["learning-variants", itemId, ...scopeKey(s)],
  enabled: !!itemId,
  queryFn: async () => must(await supabase.from("item_variants").select("id, name, notes").eq("workspace_id", s.workspaceId).eq("item_id", itemId!).order("created_at")),
});

// Conflicts are reviewed separately from unanswered learning candidates.
import type { KnowledgeConflict } from "@/core/learning/guards";
import { parseConflictAlert, approvedConflictBody } from "@/core/learning/conflict-alert";
export interface ConflictNote extends KnowledgeConflict { noteId?: string; itemId?: string | null; sourceA?: string; sourceB?: string }
export const knowledgeConflictsQuery = (s: Scope) => queryOptions({
  queryKey: ["learning", "conflicts", ...scopeKey(s)],
  queryFn: async (): Promise<ConflictNote[]> => {
    // Only conflicts the AI detected and recorded are listed; no text matching decides a conflict.
    const [decisions] = await Promise.all([
      supabase.from("guidance_decisions").select("id, data_status, message_intent, created_at").eq("workspace_id", s.workspaceId).eq("system", s.system).not("data_status->conflict_alert", "is", null).order("created_at", { ascending: false }).limit(200),
    ]);
    const list: ConflictNote[] = [];
    for (const row of must(decisions) ?? []) {
      const data = row.data_status as Record<string, unknown>;
      const raw = data["conflict_alert"] as Record<string, unknown> | null;
      if (!raw || raw["resolved"] === true) continue;
      const refs = [raw["source_a"], raw["source_b"]].filter((id): id is string => typeof id === "string").map((id) => ({ id }));
      const alert = parseConflictAlert(raw, refs);
      if (!alert) continue;
      list.push({ noteId: row.id, itemId: typeof data["item_id"] === "string" ? data["item_id"] : null,
        ...(alert.source_a ? { sourceA: alert.source_a } : {}), ...(alert.source_b ? { sourceB: alert.source_b } : {}), reason: alert.reason,
        a: { id: `${row.id}:a`, title: row.message_intent ?? "معلومة متعارضة", body: alert.reply_a, updatedAt: row.created_at },
        b: { id: `${row.id}:b`, title: row.message_intent ?? "معلومة متعارضة", body: alert.reply_b, updatedAt: row.created_at },
      });
    }
    return list;
  },
});
export function useResolveKnowledgeConflict(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ c, choice, a, b, merged }: { c: ConflictNote; choice: "a" | "b" | "merge"; a: string; b: string; merged: string }) => {
      const body = approvedConflictBody(choice, a, b, merged);
      // RPC performs approval, archiving, and note resolution in one transaction under caller RLS.
      return must(await supabase.rpc("resolve_reply_conflict", { _workspace: s.workspaceId, _system: s.system,
        _source_a: c.sourceA ?? "", _source_b: c.sourceB ?? "", _body: body, _title: c.a.title, _choice: choice,
        ...(c.noteId ? { _note: c.noteId } : {}), ...(c.itemId ? { _item: c.itemId } : {}),
        _expected_a: c.a.body, _expected_b: c.b.body,
      }));
    },
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["learning"] }); await qc.invalidateQueries({ queryKey: ["guidance"] }); },
  });
}

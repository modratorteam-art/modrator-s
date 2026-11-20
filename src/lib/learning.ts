// Manual learning: candidates come from held (unanswered) drafts; approval writes to the official source the registry already reads.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useServerFn } from "@tanstack/react-start";
import { approveLearningCandidate } from "./learning.functions";
import { scopeKey, type Scope } from "./scope";
import { classifyCandidate, resolveConflict, type ConflictChoice, type LearnKind, type LearnSection } from "@/core/learning";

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
    return rows.filter((r) => r.messages?.body?.trim()).map((r) => {
      const rawMessage = r.messages!.body!.trim();
      const question = contextualQuestion(rawMessage, r.intent_evaluations?.message_intent);
      const c = classifyCandidate({ question: rawMessage, itemId: r.conversations?.item_id ?? null });
      return {
        id: r.id, question, rawMessage, ...c, createdAt: r.created_at, conversationId: r.conversation_id,
        isTest: !!r.conversations?.is_test, customerId: r.conversations?.customer_id ?? null, customerName: r.conversations?.customers?.name ?? null,
        customerNotes: r.conversations?.customers?.notes ?? null, itemId: r.conversations?.item_id ?? null, itemName: r.conversations?.catalog_items?.name ?? null, holdReason: r.hold_reason,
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
  | { status: "conflict"; existing: string; fieldId: string | null }
  | { status: "done"; fieldCreated: { id: string; label: string } | null; delivered: boolean; resumed: boolean; deliveryError: string | null; target: { kind: string; fieldLabel?: string }; guidanceCardId: string | null };

/** One click runs the whole server pipeline: save → internal AI field check → create field → send reply → resume auto replies. */
export function useApproveCandidate(_s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(approveLearningCandidate);
  return useMutation({
    mutationFn: async (v: ApproveInput): Promise<ApproveOutcome> => {
      if (v.section === "guidance") throw new Error("قسم التوجيه يُعتمد ببطاقة توجيه");
      return await fn({ data: { draftId: v.candidate.id, section: v.section, title: v.title, body: v.body, itemId: v.itemId ?? null, variantId: v.variantId ?? null, fieldId: v.fieldId ?? null, choice: v.choice ?? null, conditions: v.conditions ?? null, resolution: v.resolution ?? null, dontText: v.dontText ?? null, itemIds: v.itemIds ?? null } }) as ApproveOutcome;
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

// Conflicts among already-approved general answers ("فك التعارض").
import { findKnowledgeConflicts, type KnowledgeConflict } from "@/core/learning/guards";
export const knowledgeConflictsQuery = (s: Scope) => queryOptions({
  queryKey: ["learning", "conflicts", ...scopeKey(s)],
  queryFn: async (): Promise<KnowledgeConflict[]> => {
    const rows = must(await supabase.from("workspace_knowledge").select("id, title, body, updated_at")
      .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("active", true).limit(500)) ?? [];
    return findKnowledgeConflicts(rows.map((r) => ({ id: r.id, title: r.title, body: r.body, updatedAt: r.updated_at })));
  },
});
/** keep "a" | "b": deactivate the other; merge: a gets both, b deactivated. Old rows are deactivated, never deleted. */
export function useResolveKnowledgeConflict() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ c, choice }: { c: KnowledgeConflict; choice: "a" | "b" | "merge" }) => {
      const keep = choice === "b" ? c.b : c.a, drop = choice === "b" ? c.a : c.b;
      if (choice === "merge") must(await supabase.from("workspace_knowledge").update({ body: resolveConflict(c.a.body, c.b.body, "merge") }).eq("id", c.a.id).select("id"));
      must(await supabase.from("workspace_knowledge").update({ active: false }).eq("id", drop.id).select("id"));
      return keep.id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["learning"] }),
  });
}

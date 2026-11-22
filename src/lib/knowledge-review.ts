// Browser reads for the knowledge assistant + review center (RLS scoped). Writes go through knowledge.functions.ts.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Scope } from "./scope";

const db = supabase as unknown as { from: (t: string) => any };

export interface KThread { id: string; title: string; updated_at: string; origin?: string | null; origin_ref?: string | null; status?: string }
export interface KMessage { id: string; role: "owner" | "assistant" | "system"; body: string; meta?: { attachments?: unknown; text?: string; proposals?: unknown } | null; created_at: string; client_key?: string | null }
export interface KProposal {
  id: string; action_type: string; target_source_type: string; status: string;
  base_snapshot: Record<string, unknown> | null; proposed_payload: Record<string, unknown>;
  target_record_id?: string | null;
  facts: { text: string; nature: string }[]; reason_context: string; impact: string; created_at: string;
}
export interface KVersion { id: string; source_id: string; version_number: number; diff_summary: string; author_type: string; created_at: string }

async function rows<T>(q: Promise<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const r = await q;
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}

export const knowledgeThreadsQuery = (s: Scope) => queryOptions({
  queryKey: ["knowledge-threads", s.workspaceId],
  queryFn: () => rows<KThread>(db.from("knowledge_threads").select("id,title,updated_at,origin,origin_ref,status").eq("workspace_id", s.workspaceId).neq("origin", "review").order("updated_at", { ascending: false }).limit(50)),
});

// The customer conversation a system-opened topic came from (origin_ref = draft:<id>), or null.
export const threadConversationQuery = (s: Scope, originRef: string | null | undefined) => queryOptions({
  queryKey: ["knowledge-thread-conversation", s.workspaceId, originRef ?? ""],
  queryFn: async (): Promise<string | null> => {
    const draftId = originRef?.startsWith("draft:") ? originRef.slice(6) : null;
    if (!draftId) return null;
    const r = await db.from("reply_drafts").select("conversation_id").eq("workspace_id", s.workspaceId).eq("id", draftId).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data?.conversation_id as string | undefined) ?? null;
  },
});

// Threads where the owner already wrote something: they leave "suggested topics" and live under "your conversations".
export const engagedThreadsQuery = (s: Scope) => queryOptions({
  queryKey: ["knowledge-engaged", s.workspaceId],
  queryFn: async () => new Set((await rows<{ thread_id: string }>(db.from("knowledge_messages").select("thread_id").eq("workspace_id", s.workspaceId).eq("role", "owner").limit(2000))).map((r) => r.thread_id)),
});

export const knowledgeMessagesQuery = (s: Scope, threadId: string) => queryOptions({
  queryKey: ["knowledge-messages", s.workspaceId, threadId],
  queryFn: () => rows<KMessage>(db.from("knowledge_messages").select("id,role,body,meta,created_at,client_key").eq("workspace_id", s.workspaceId).eq("thread_id", threadId).order("created_at")),
});

export const knowledgeProposalsQuery = (s: Scope, open: boolean) => queryOptions({
  queryKey: ["knowledge-proposals", s.workspaceId, open],
  queryFn: () => {
    const q = db.from("knowledge_proposals").select("*").eq("workspace_id", s.workspaceId);
    return rows<KProposal>((open ? q.in("status", ["draft", "pending_approval", "conflict"]) : q.in("status", ["approved", "rejected"])).order("created_at", { ascending: false }).limit(100));
  },
});

export const knowledgeVersionsQuery = (s: Scope) => queryOptions({
  queryKey: ["knowledge-versions", s.workspaceId],
  queryFn: () => rows<KVersion>(db.from("knowledge_source_versions").select("id,source_id,version_number,diff_summary,author_type,created_at").eq("workspace_id", s.workspaceId).order("created_at", { ascending: false }).limit(100)),
});

/** Field-level diff between the official snapshot and the proposed payload (only changed keys). */
export function diffFields(before: Record<string, unknown> | null, after: Record<string, unknown>) {
  const show = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
  return Object.keys(after)
    .map((k) => ({ key: k, before: show(before?.[k]), after: show(after[k]) }))
    .filter((d) => d.before !== d.after);
}

export type ProposalView =
  | { kind: "split"; parts: { title: string; description: string; purpose: string }[] }
  | { kind: "merge"; targetId: string | null; mergeIds: string[]; merged: { key: string; value: string }[] }
  | { kind: "schema_change"; mode: "create" | "rename"; field_name: string; scope: string; field_key: string; data_type: string; description: string }
  | { kind: "diff" };

const str = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** Owner-readable structure for advanced proposals (instead of raw JSON). */
export function proposalView(p: Pick<KProposal, "action_type" | "proposed_payload" | "base_snapshot"> & { target_record_id?: string | null }): ProposalView {
  const pl = p.proposed_payload ?? {};
  if (p.action_type === "split") {
    const parts = Array.isArray(pl["parts"]) ? (pl["parts"] as Record<string, unknown>[]) : [];
    return { kind: "split", parts: parts.map((x) => ({ title: str(x?.["title"]), description: str(x?.["description"]), purpose: str(x?.["purpose"] ?? x?.["reason"]) })) };
  }
  if (p.action_type === "merge") {
    const ids = Array.isArray(pl["merge_ids"]) ? (pl["merge_ids"] as unknown[]).map(String) : [];
    return { kind: "merge", targetId: p.target_record_id ?? null, mergeIds: ids, merged: Object.keys(pl).filter((k) => k !== "merge_ids").map((k) => ({ key: k, value: str(pl[k]) })) };
  }
  if (p.action_type === "schema_change") {
    const base = p.base_snapshot ?? {};
    return { kind: "schema_change", mode: p.target_record_id ? "rename" : "create", field_name: str(pl["label"] ?? base["label"]), scope: str(base["scope"] ?? pl["scope"]), field_key: str(pl["field_key"] ?? base["field_key"]) || "يُولَّد تلقائيًا", data_type: str(pl["data_type"] ?? base["data_type"]), description: str(pl["description"]) };
  }
  return { kind: "diff" };
}

/** Proposals attached to one assistant message (shown inline in the chat with an approve button). */
export const proposalsByIdsQuery = (s: Scope, ids: string[]) => queryOptions({
  queryKey: ["knowledge-proposals", s.workspaceId, "ids", ids.join(",")],
  queryFn: () => rows<KProposal>(db.from("knowledge_proposals").select("*").eq("workspace_id", s.workspaceId).in("id", ids)),
});

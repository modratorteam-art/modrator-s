// Browser reads for the knowledge assistant + review center (RLS scoped). Writes go through knowledge.functions.ts.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Scope } from "./scope";

const db = supabase as unknown as { from: (t: string) => any };

export interface KThread { id: string; title: string; updated_at: string }
export interface KMessage { id: string; role: "owner" | "assistant" | "system"; body: string; created_at: string }
export interface KProposal {
  id: string; action_type: string; target_source_type: string; status: string;
  base_snapshot: Record<string, unknown> | null; proposed_payload: Record<string, unknown>;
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
  queryFn: () => rows<KThread>(db.from("knowledge_threads").select("id,title,updated_at").eq("workspace_id", s.workspaceId).order("updated_at", { ascending: false }).limit(50)),
});

export const knowledgeMessagesQuery = (s: Scope, threadId: string) => queryOptions({
  queryKey: ["knowledge-messages", s.workspaceId, threadId],
  queryFn: () => rows<KMessage>(db.from("knowledge_messages").select("id,role,body,created_at").eq("workspace_id", s.workspaceId).eq("thread_id", threadId).order("created_at")),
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

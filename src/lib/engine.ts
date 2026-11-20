// Client hooks for engine data. Engine logic runs on the server (engine.functions.ts).
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { duplicateFlow, runWorkflowTimeouts, processConversationEvent, resumeAutomation, reviewIntentEvaluation, saveFlowVersion, setFlowActive, submitManualReply } from "./engine.functions";

type T = Database["public"]["Tables"];
export type ReplyDraft = T["reply_drafts"]["Row"];
export type IntentEval = T["intent_evaluations"]["Row"];

function must<D>(r: { data: D; error: { message: string } | null }): NonNullable<D> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<D>;
}

export const engineQuery = (s: Scope, conversationId: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), conversationId, "engine"],
    queryFn: async () => {
      const [ev, dr, ex, evs, rv] = await Promise.all([
        supabase.from("intent_evaluations").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20),
        supabase.from("reply_drafts").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20),
        supabase.from("workflow_executions").select("*, flows(name), workflow_execution_steps(id, node_id, outcome, reason, created_at)").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(5),
        supabase.from("engine_events").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(10),
        supabase.from("intent_reviews").select("*").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(50),
      ]);
      return { evaluations: must(ev), drafts: must(dr), executions: must(ex), events: must(evs), reviews: must(rv) };
    },
  });

export function useProcessEvent(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(processConversationEvent);
  return useMutation({
    mutationFn: (v: { eventType: "customer_message" | "test_message" | "resume"; text?: string; messageId?: string; dedupeKey: string }) =>
      fn({ data: { conversationId, ...v } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

export function useManualReply(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(submitManualReply);
  return useMutation({
    mutationFn: (v: { body: string; reason: string | null; attachments?: { kind: "image" | "audio"; path: string; mime: string }[] }) => fn({ data: { conversationId, ...v } }),
    onSettled: () => { qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }); qc.invalidateQueries({ queryKey: ["catalog", ...scopeKey(s)] }); },
  });
}

export function useResumeAutomation(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(resumeAutomation);
  return useMutation({
    mutationFn: () => fn({ data: { conversationId } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }),
  });
}

export function useReviewDraft(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { id: string; status: "approved" | "cancelled"; body?: string }) =>
      void must(await supabase.from("reply_drafts").update({ status: v.status, ...(v.body != null ? { body: v.body } : {}) }).eq("id", v.id)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

export function useSetConversationItem(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string | null) => void must(await supabase.from("conversations").update({ item_id: itemId }).eq("id", conversationId)),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }),
  });
}

export const flowDetailQuery = (s: Scope, flowId: string) =>
  queryOptions({
    queryKey: ["flows", ...scopeKey(s), flowId],
    queryFn: async () => {
      const flow = must(await supabase.from("flows").select("*").eq("id", flowId).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle());
      const versions = must(await supabase.from("flow_versions").select("id, version, created_at, definition").eq("flow_id", flowId).order("version", { ascending: false }));
      return { flow, versions };
    },
  });

export function useSaveFlowVersion(s: Scope, flowId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(saveFlowVersion);
  return useMutation({
    mutationFn: (definition: unknown) => fn({ data: { flowId, definition } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["flows", ...scopeKey(s)] }),
  });
}

export function useSetFlowActive(s: Scope, flowId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(setFlowActive);
  return useMutation({
    mutationFn: (active: boolean) => fn({ data: { flowId, active } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["flows", ...scopeKey(s)] }),
  });
}

export function useReviewIntent(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(reviewIntentEvaluation);
  return useMutation({
    mutationFn: (v: { evaluationId: string; correctedIntent: string; note: string | null }) => fn({ data: v }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

export function useDuplicateFlow(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(duplicateFlow);
  return useMutation({ mutationFn: (flowId: string) => fn({ data: { flowId } }), onSettled: () => qc.invalidateQueries({ queryKey: ["flows", ...scopeKey(s)] }) });
}

export function useRunTimeouts(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(runWorkflowTimeouts);
  return useMutation({ mutationFn: () => fn(), onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }) });
}

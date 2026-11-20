// Client queries for the reply-engine monitor. Reads the two-stage log stored on guidance_decisions (RLS-scoped).
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { scopeKey, type Scope } from "./scope";
import type { DataPlan, RejectedRequest, RetrievedData } from "@/core/registry";

export interface TwoStageLog { version: string; plan: DataPlan | null; rejected: RejectedRequest[]; retrieved: RetrievedData[]; error: string | null; fallback: boolean }
export interface ExecutionRow { id: string; created_at: string; conversation_id: string; message_intent: string | null; decision: { action?: string; reason?: string | null; mode?: string } | null; twoStage: TwoStageLog | null }

export const executionsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["engine-executions", ...scopeKey(s)],
    queryFn: async (): Promise<ExecutionRow[]> => {
      const r = await supabase.from("guidance_decisions").select("id, created_at, conversation_id, message_intent, decision, data_status")
        .eq("workspace_id", s.workspaceId).eq("system", s.system).order("created_at", { ascending: false }).limit(30);
      if (r.error) throw new Error(r.error.message);
      return (r.data ?? []).map((x) => {
        const ds = (x.data_status ?? {}) as { two_stage?: TwoStageLog };
        return { id: x.id, created_at: x.created_at, conversation_id: x.conversation_id, message_intent: x.message_intent, decision: x.decision as ExecutionRow["decision"], twoStage: ds.two_stage ?? null };
      });
    },
  });

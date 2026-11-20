import type { Database } from "@/integrations/supabase/types";
import type { IntentEvaluation } from "./index";

/** Reuse stored content, but do not replay transition signals or classify a repeated input as a change. */
export function reuseIntentEvaluation(last: Database["public"]["Tables"]["intent_evaluations"]["Row"], provider: string): IntentEvaluation {
  const list = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];
  return {
    primary_intent: last.primary_intent, sub_intents: list(last.sub_intents), alternatives: list(last.alternatives),
    confidence: Number(last.confidence), state: last.state as IntentEvaluation["state"], evidence: list(last.evidence),
    contradicting_evidence: list(last.contradicting_evidence), missing_info: list(last.missing_info), conflicts: list(last.conflicts),
    previous_intent: last.primary_intent, changed: false, change_reason: null, next_intent: last.next_intent,
    recommended_action: last.recommended_action ?? "answer_from_sources", needs_human: last.needs_human, signals: [], provider,
    situations: list(last.situations), needs: list(last.needs), item_id: last.item_id ?? null,
    general_intent: last.general_intent ?? null, message_intent: last.message_intent ?? null,
    topic_changed: last.topic_changed ?? false,
  };
}
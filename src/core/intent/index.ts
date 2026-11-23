// Intent Engine: provider-agnostic intent evaluation. Business logic never depends on one AI vendor.
// An intent is a revisable inference, never a fact. The engine never sends messages or runs flows;
// it returns a structured result plus signals that the workflow engine consumes.
export type IntentState = "undetermined" | "possible" | "likely" | "confirmed";
export type System = "services" | "ecommerce";

/** Bump whenever classification rules/prompt change; stored on every evaluation. */
export const INTENT_RULES_VERSION = "intent-v10";

/** Per-system vocabulary. Intents outside a system's list are never accepted for it. */
const SHARED = ["greeting", "goodbye", "ask_details", "ask_price", "hesitation", "objection", "complaint", "human_request", "other"] as const;
export const INTENT_VOCAB: Record<System, readonly string[]> = {
  services: [...SHARED, "ask_service", "ask_availability", "book_service", "booking_status", "change_booking", "cancel_booking"],
  ecommerce: [...SHARED, "ask_product", "ask_availability", "ask_shipping", "place_order", "confirm_order", "order_status", "cancel_order", "exchange", "return", "refund"],
};
export function normalizeIntent(system: System, intent: string | null | undefined): string | null {
  const v = intent?.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!v) return null;
  return INTENT_VOCAB[system].includes(v) ? v : null;
}

export interface ScoredIntent { intent: string; confidence: number }

export interface IntentInput {
  system: System;
  currentMessage: string;
  history: { direction: string; body: string }[];
  customer: { name: string; notes?: string | null } | null;
  /** Regions the business ships to (names only), so shipping questions can be tied to a place. */
  shippingRegions?: string[];
  item: { name: string; summary: string | null } | null;
  operation: { kind: "order" | "booking"; status: string } | null;
  previous: { primary_intent: string | null; confidence: number; state: IntentState }[];
  events: string[];
  /** Registered guidance situations (names) the analysis may detect. */
  situations?: { id: string; name: string }[];
  previousGeneral?: string | null;
  /** Catalog items the customer may be talking about (current one is `item`). */
  items?: { id: string; name: string }[];
}

/** Raw output a provider must return. */
export interface RawIntent {
  primary: ScoredIntent | null;
  sub: ScoredIntent[];
  alternatives: ScoredIntent[];
  evidence: string[];
  contradicting?: string[];
  missing: string[];
  conflicts: string[];
  next: string | null;
  changeReason?: string | null;
  generalIntent?: string | null;
  topicChanged?: boolean;
  messageIntent?: string | null;
  situations?: { id?: string | null; name: string; explicit: boolean }[];
  needs?: string[];
  itemId?: string | null;
  /** Provider-reported token usage for billing (never an estimate). */
  usage?: { model: string; inputTokens: number | null; outputTokens: number | null } | null;
}

export interface IntentProvider {
  readonly name: string;
  readonly model?: string;
  available(): boolean;
  evaluate(input: IntentInput): Promise<RawIntent>;
}

export type IntentSignal = "IntentDetected" | "IntentUpdated" | "IntentConfidenceLow" | "IntentConflictDetected" | "IntentUnresolved";

export interface IntentEvaluation {
  primary_intent: string | null;
  sub_intents: ScoredIntent[];
  alternatives: ScoredIntent[];
  confidence: number;
  state: IntentState;
  evidence: string[];
  contradicting_evidence: string[];
  missing_info: string[];
  conflicts: string[];
  previous_intent: string | null;
  changed: boolean;
  change_reason: string | null;
  next_intent: string | null;
  recommended_action: string;
  needs_human: boolean;
  signals: IntentSignal[];
  provider: string;
  general_intent?: string | null;
  message_intent?: string | null;
  topic_changed?: boolean;
  situations?: { id?: string | null; name: string; explicit: boolean }[];
  needs?: string[];
  item_id?: string | null;
}

const clamp = (n: unknown) => Math.max(0, Math.min(1, Number.isFinite(Number(n)) ? Number(n) : 0));
export const LOW_CONFIDENCE = 0.5;
/** Sensitive actions are never executed from an estimated intent alone. */
export const SENSITIVE_INTENTS = ["cancel_order", "change_booking", "cancel_booking", "refund", "return", "exchange"];

/** Confidence + evidence → state. Contradictions lower certainty; they are never treated as proof of deception. */
export function stateFor(confidence: number, evidenceCount: number, conflictCount: number): IntentState {
  const c = conflictCount > 0 ? confidence * 0.8 : confidence;
  if (c < 0.3) return "undetermined";
  if (c < 0.6) return "possible";
  if (c >= 0.85 && evidenceCount >= 2 && conflictCount === 0) return "confirmed";
  return "likely";
}

/** Signals the workflow engine can react to. Extensible; never tied to specific flow names. */
export function deriveSignals(e: Pick<IntentEvaluation, "primary_intent" | "previous_intent" | "changed" | "confidence" | "conflicts" | "state">): IntentSignal[] {
  const s: IntentSignal[] = [];
  if (!e.primary_intent || e.state === "undetermined") s.push("IntentUnresolved");
  else if (e.previous_intent === null) s.push("IntentDetected");
  else if (e.changed) s.push("IntentUpdated");
  if (e.primary_intent && e.confidence < LOW_CONFIDENCE) s.push("IntentConfidenceLow");
  if (e.conflicts.length) s.push("IntentConflictDetected");
  return s;
}

/** The classifier sometimes writes "none"/"لا يوجد" instead of an empty list; that is not missing info. */
export function isPlaceholderMissing(m: string): boolean {
  return /^\s*(none|null|n\/a|na|nothing|no|-|لا يوجد|لا شيء|مفيش|لا)?\s*\.?\s*$/i.test(String(m ?? ""));
}

function recommend(primary: string | null, state: IntentState, missing: string[], conflicts: string[]): { action: string; human: boolean } {
  if (conflicts.length) return { action: "clarify_conflict", human: true };
  if (!primary || state === "undetermined") return { action: missing.length ? "ask_clarifying_question" : "ask_clarifying_question", human: false };
  if (primary === "human_request" || primary === "complaint") return { action: "handoff_human", human: true };
  if (SENSITIVE_INTENTS.includes(primary)) return { action: "verify_record_then_human", human: true };
  if (missing.length) return { action: "request_missing_info", human: false };
  if (state === "possible") return { action: "ask_clarifying_question", human: false };
  return { action: "answer_from_sources", human: false };
}

export function finalizeIntent(raw: RawIntent, previous: IntentInput["previous"], provider: string, system?: System): IntentEvaluation {
  const prev = previous[0]?.primary_intent ?? null;
  const norm = (i: string) => (system ? normalizeIntent(system, i) : i.trim() || null);
  const primary = raw.primary ? norm(raw.primary.intent) : null;
  const conf = primary && raw.primary ? clamp(raw.primary.confidence) : 0;
  const scoredList = (l: ScoredIntent[]) => l.map((s) => ({ intent: norm(s.intent), confidence: clamp(s.confidence) }))
    .filter((s): s is ScoredIntent => !!s.intent && s.intent !== primary);
  const evidence = raw.evidence.slice(0, 10);
  const conflicts = raw.conflicts.slice(0, 10);
  const missing = raw.missing.filter((m) => !isPlaceholderMissing(m)).slice(0, 10);
  const state = primary ? stateFor(conf, evidence.length, conflicts.length) : "undetermined";
  // Don't flip intent on weak evidence: a change needs at least "likely".
  const changed = prev !== null && primary !== null && prev !== primary && (state === "likely" || state === "confirmed");
  const effPrimary = primary; // weak readings stay "possible" and are not flagged as a change
  const r = recommend(effPrimary, state, missing, conflicts);
  const base = {
    primary_intent: effPrimary, previous_intent: prev, changed, confidence: conf, conflicts, state,
  };
  return {
    ...base,
    sub_intents: scoredList(raw.sub),
    alternatives: scoredList(raw.alternatives),
    evidence,
    contradicting_evidence: (raw.contradicting ?? []).slice(0, 10),
    missing_info: missing,
    change_reason: changed ? (raw.changeReason?.trim() || `تغيرت النية من ${prev} إلى ${primary}`) : null,
    next_intent: conf >= LOW_CONFIDENCE && raw.next ? norm(raw.next) : null,
    recommended_action: r.action,
    needs_human: r.human,
    signals: deriveSignals(base),
    provider,
    general_intent: raw.generalIntent ?? null,
    message_intent: raw.messageIntent ?? null,
    topic_changed: Boolean(raw.topicChanged),
    situations: (raw.situations ?? []).slice(0, 10),
    needs: (raw.needs ?? []).slice(0, 5),
    item_id: raw.itemId ?? null,
  };
}

/** Used when no AI provider is configured or it fails: never pretends analysis happened. */
export function unavailableEvaluation(previous: IntentInput["previous"], reason: string): IntentEvaluation {
  return {
    primary_intent: null, sub_intents: [], alternatives: [], confidence: 0, state: "undetermined",
    evidence: [], contradicting_evidence: [], missing_info: reason ? [reason] : [], conflicts: [], previous_intent: previous[0]?.primary_intent ?? null,
    changed: false, change_reason: null, next_intent: null, recommended_action: "handoff_human", needs_human: true,
    signals: ["IntentUnresolved"], provider: "unavailable",
  };
}

/** Stable fingerprint of what the classifier would see; identical input → reuse the last evaluation (no AI call). */
export function intentInputHash(system: System, message: string, opStatus: string | null, itemId: string | null): string {
  const s = `${system}|${message.trim().replace(/\s+/g, " ")}|${opStatus ?? ""}|${itemId ?? ""}`;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16);
}

export function canActOnIntent(e: IntentEvaluation, verifiedState: boolean): boolean {
  if (!e.primary_intent) return false;
  if (SENSITIVE_INTENTS.includes(e.primary_intent)) return verifiedState && e.state === "confirmed";
  return e.state === "likely" || e.state === "confirmed";
}

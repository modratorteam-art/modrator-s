// Automatic follow-up (replaces hand-built flows): a few plain settings generate one hidden internal flow
// per system using the existing engine (wait/timeout/loop guard/handoff). Pure, no I/O.
import type { WorkflowDefinition } from "./index";

export interface FollowupSettings {
  enabled: boolean;
  wait_minutes: number;          // wait before a reminder
  max_reminders: number;         // 0 = no reminders
  handoff_after_reminders: boolean;
  handoff_on_conflict: boolean;  // off → the reply is held for review (never sent), no handover
  handoff_on_missing_data: boolean; // off → held for review instead of handover
  pause_after_handoff: boolean;
}
export const DEFAULT_FOLLOWUP: FollowupSettings = {
  enabled: false, wait_minutes: 120, max_reminders: 1, handoff_after_reminders: true,
  handoff_on_conflict: true, handoff_on_missing_data: true, pause_after_handoff: true,
};

export function cleanFollowup(v: unknown): FollowupSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const num = (x: unknown, d: number, min: number, max: number) => {
    const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
  };
  const bool = (x: unknown, d: boolean) => (typeof x === "boolean" ? x : d);
  const D = DEFAULT_FOLLOWUP;
  return {
    enabled: bool(o["enabled"], D.enabled),
    wait_minutes: num(o["wait_minutes"], D.wait_minutes, 1, 10080),
    max_reminders: num(o["max_reminders"], D.max_reminders, 0, 10),
    handoff_after_reminders: bool(o["handoff_after_reminders"], D.handoff_after_reminders),
    handoff_on_conflict: bool(o["handoff_on_conflict"], D.handoff_on_conflict),
    handoff_on_missing_data: bool(o["handoff_on_missing_data"], D.handoff_on_missing_data),
    pause_after_handoff: bool(o["pause_after_handoff"], D.pause_after_handoff),
  };
}

export const REMINDER_NODE = "تذكير";
/**
 * receive → cards decide + reply → wait → (customer replies → back to receive, reminder count resets)
 *                                        → (timeout → reminder → wait …; after max → handover or end)
 */
export function buildFollowupFlow(s: FollowupSettings): WorkflowDefinition {
  const handoffActions = [{ type: "request_human" as const }, ...(s.pause_after_handoff ? [{ type: "pause_auto_reply" as const }] : [])];
  const afterReminders = s.handoff_after_reminders ? "تحويل" : "إنهاء";
  return {
    start: "استقبال",
    priority: 1000, // old active flows (if any) stay preferred until moved
    nodes: [
      { id: "استقبال", type: "start", label: "استقبال الرسالة والرد وفق بطاقات التوجيه",
        actions: [{ type: "set_context", key: `__iter:${REMINDER_NODE}`, value: "0" }, { type: "draft_reply" }] },
      { id: "انتظار", type: "wait", label: "انتظار رد العميل", timeout_minutes: s.wait_minutes, timeout_to: s.max_reminders > 0 ? REMINDER_NODE : afterReminders },
      ...(s.max_reminders > 0 ? [{ id: REMINDER_NODE, type: "action" as const, label: "تذكير لطيف", max_iterations: s.max_reminders, loop_exit_to: afterReminders, actions: [{ type: "draft_reply" as const }] }] : []),
      ...(s.handoff_after_reminders ? [{ id: "تحويل", type: "action" as const, label: "تحويل لموظف", actions: handoffActions }] : []),
      { id: "إنهاء", type: "exit", label: "إنهاء" },
    ],
    transitions: [
      { id: "t1", from: "استقبال", to: "انتظار", priority: 1, conditions: [], is_default: true },
      { id: "t2", from: "انتظار", to: "استقبال", priority: 1, conditions: [], is_default: true, reason: "رد العميل" },
      ...(s.max_reminders > 0 ? [{ id: "t3", from: REMINDER_NODE, to: "انتظار", priority: 1, conditions: [], is_default: true }] : []),
      ...(s.handoff_after_reminders ? [{ id: "t4", from: "تحويل", to: "إنهاء", priority: 1, conditions: [], is_default: true }] : []),
    ],
  };
}

/** Preview of moving an old flow: its waits/reminders/handovers → settings, its reply steps → suggested cards (review only). */
export interface MigrationPreview { flowId: string; name: string; waits: number[]; reminders: number; handoff: boolean; pause: boolean; suggestions: string[] }
export function previewFlow(flow: { id: string; name: string }, def: WorkflowDefinition | null): MigrationPreview {
  const nodes = def?.nodes ?? [];
  const waits = nodes.filter((n) => n.type === "wait" && n.timeout_minutes).map((n) => n.timeout_minutes!);
  const reminderTargets = new Set(nodes.filter((n) => n.timeout_to).map((n) => n.timeout_to!));
  const reminders = Math.max(0, ...nodes.filter((n) => reminderTargets.has(n.id) && n.actions?.some((a) => a.type === "draft_reply")).map((n) => n.max_iterations ?? 1));
  const acts = nodes.flatMap((n) => n.actions ?? []);
  return {
    flowId: flow.id, name: flow.name, waits, reminders,
    handoff: acts.some((a) => a.type === "request_human"), pause: acts.some((a) => a.type === "pause_auto_reply"),
    suggestions: nodes.filter((n) => n.actions?.some((a) => a.type === "draft_reply") && !reminderTargets.has(n.id) && n.label.trim()).map((n) => n.label.trim()),
  };
}
export function settingsFromPreviews(prev: MigrationPreview[], base: FollowupSettings): FollowupSettings {
  const waits = prev.flatMap((p) => p.waits);
  if (!prev.length) return base;
  return cleanFollowup({
    ...base, enabled: true,
    wait_minutes: waits.length ? Math.min(...waits) : base.wait_minutes,
    max_reminders: Math.max(base.enabled ? base.max_reminders : 0, ...prev.map((p) => p.reminders)),
    handoff_after_reminders: prev.some((p) => p.handoff) || base.handoff_after_reminders,
    pause_after_handoff: prev.some((p) => p.pause) || base.pause_after_handoff,
  });
}

/** Pause caused only by the follow-up running out (customer went quiet), not by a person or a problem. */
export const FOLLOWUP_PAUSE_REASON = "followup_timeout";
/**
 * The customer coming back after a follow-up handover resumes automation for that message, so orders and
 * questions are handled again. Any other pause (manual reply, conflict, missing data, repetition) stays manual.
 */
export function autoResumeOnReply(conv: { auto_reply_paused: boolean; pause_reason: string | null }, eventType: string): boolean {
  return conv.auto_reply_paused && conv.pause_reason === FOLLOWUP_PAUSE_REASON && (eventType === "customer_message" || eventType === "test_message");
}
/** Reason to store when an effect pauses the chat: only a timeout-driven handover is the follow-up kind. */
export const pauseReasonFor = (eventType: string): string | null => (eventType === "timeout" ? FOLLOWUP_PAUSE_REASON : null);

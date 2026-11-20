import { describe, expect, it } from "vitest";
import { runWorkflow, validateDefinition, selectFlow, type EngineInput, type WorkflowDefinition } from "./index";
import { buildFollowupFlow, cleanFollowup, previewFlow, settingsFromPreviews, DEFAULT_FOLLOWUP } from "./followup";
import { validateDecision } from "../guidance";

const T0 = 1_000_000_000_000;
const inp = (o: Partial<EngineInput> = {}): EngineInput => ({ eventId: `e${Math.random()}`, eventType: "customer_message", message: "مرحبا", now: T0, intent: null, ...o });
const S = cleanFollowup({ ...DEFAULT_FOLLOWUP, enabled: true, wait_minutes: 60, max_reminders: 2 });
const def = buildFollowupFlow(S);
type St = { current: string; stepCount: number; budget: number; context: Record<string, string> };
const step = (st: St, i: EngineInput, resuming: boolean) => { const r = runWorkflow(def, st, i, resuming); return { r, st: { current: r.current, stepCount: r.stepCount, budget: 200, context: r.context } }; };
const types = (r: { effects: { action: { type: string } }[] }) => r.effects.map((e) => e.action.type).filter((t) => t !== "set_context");

describe("automatic follow-up (replaces flows)", () => {
  it("generated flow is valid", () => expect(validateDefinition(def)).toEqual([]));
  it("1 wait → one reminder after the set time, exactly once", () => {
    let { r, st } = step({ current: def.start, stepCount: 0, budget: 200, context: {} }, inp(), false);
    expect(r.status).toBe("waiting"); expect(types(r)).toEqual(["draft_reply"]);
    ({ r } = step(st, inp({ eventType: "timeout", now: T0 + 59 * 60_000 }), true));
    expect(r.effects).toHaveLength(0); // not due
    const due = inp({ eventType: "timeout", now: T0 + 61 * 60_000 });
    ({ r, st } = step(st, due, true));
    expect(types(r)).toEqual(["draft_reply"]); expect(r.current).toBe("انتظار");
    const again = step(st, { ...due, now: T0 + 62 * 60_000 }, true).r; // same moment repeated → nothing new
    expect(again.effects).toHaveLength(0);
  });
  it("2 reminders run out → handover + pause", () => {
    let st: St = { current: def.start, stepCount: 0, budget: 200, context: {} };
    let r; ({ st } = step(st, inp(), false));
    let t = T0; const all: string[] = [];
    for (let k = 0; k < 3; k++) { t += 61 * 60_000; ({ r, st } = step(st, inp({ eventType: "timeout", now: t }), true)); all.push(...types(r)); }
    expect(all).toEqual(["draft_reply", "draft_reply", "request_human", "pause_auto_reply"]);
    expect(r!.status).toBe("completed");
  });
  it("customer reply resets the reminder count", () => {
    let st: St = { current: def.start, stepCount: 0, budget: 200, context: {} };
    ({ st } = step(st, inp(), false));
    let r; ({ r, st } = step(st, inp({ eventType: "timeout", now: T0 + 61 * 60_000 }), true));
    ({ r, st } = step(st, inp({ now: T0 + 70 * 60_000 }), true));
    expect(types(r)).toEqual(["draft_reply"]);
    ({ r, st } = step(st, inp({ eventType: "timeout", now: T0 + 140 * 60_000 }), true));
    ({ r, st } = step(st, inp({ eventType: "timeout", now: T0 + 210 * 60_000 }), true));
    expect(types(r)).toEqual(["draft_reply"]); // still a reminder, not a handover
  });
  it("no handover setting → ends quietly after reminders", () => {
    const d = buildFollowupFlow(cleanFollowup({ ...S, handoff_after_reminders: false, max_reminders: 0 }));
    expect(validateDefinition(d)).toEqual([]);
    const a = runWorkflow(d, { current: d.start, stepCount: 0, budget: 50, context: {} }, inp(), false);
    const b = runWorkflow(d, { current: a.current, stepCount: a.stepCount, budget: 50, context: a.context }, inp({ eventType: "timeout", now: T0 + 61 * 60_000 }), true);
    expect(b.status).toBe("completed"); expect(types(b)).toEqual([]);
  });
  it("3 unresolved conflict → handover without reply", () => expect(validateDecision({ action: "reply" }, { unresolved: 1, dataFailed: false, missingRequired: false }).action).toBe("handoff"));
  it("4 missing data → clarifying question", () => expect(validateDecision({ action: "reply" }, { unresolved: 0, dataFailed: false, missingRequired: true }).action).toBe("ask_info"));
  it("5 a run pinned to an old flow version keeps advancing after the move", () => {
    const old: WorkflowDefinition = { start: "a", nodes: [{ id: "a", type: "start", label: "a" }, { id: "w", type: "wait", label: "w", timeout_minutes: 5, timeout_to: "r" }, { id: "r", type: "action", label: "تذكير", actions: [{ type: "draft_reply" }] }, { id: "x", type: "exit", label: "x" }],
      transitions: [{ id: "1", from: "a", to: "w", priority: 1, conditions: [] }, { id: "2", from: "w", to: "x", priority: 1, conditions: [] }, { id: "3", from: "r", to: "x", priority: 1, conditions: [] }] };
    const a = runWorkflow(old, { current: "a", stepCount: 0, budget: 50, context: {} }, inp(), false);
    const b = runWorkflow(old, { current: a.current, stepCount: a.stepCount, budget: 50, context: a.context }, inp({ eventType: "timeout", now: T0 + 6 * 60_000 }), true);
    expect(types(b)).toEqual(["draft_reply"]); expect(b.status).toBe("completed");
  });
  it("move preview converts waits/reminders/handover into settings; replies become suggestions only", () => {
    const old: WorkflowDefinition = { start: "a", nodes: [{ id: "a", type: "start", label: "الترحيب", actions: [{ type: "draft_reply" }] }, { id: "w", type: "wait", label: "w", timeout_minutes: 90, timeout_to: "r" }, { id: "r", type: "action", label: "تذكير", max_iterations: 3, actions: [{ type: "draft_reply" }] }, { id: "h", type: "action", label: "h", actions: [{ type: "request_human" }] }, { id: "x", type: "exit", label: "x" }], transitions: [] };
    const p = previewFlow({ id: "f", name: "قديم" }, old);
    expect(p).toMatchObject({ waits: [90], reminders: 3, handoff: true, suggestions: ["الترحيب"] });
    expect(settingsFromPreviews([p], DEFAULT_FOLLOWUP)).toMatchObject({ enabled: true, wait_minutes: 90, max_reminders: 3, handoff_after_reminders: true });
  });
  it("7 moving twice changes nothing (no flows left → settings unchanged)", () => expect(settingsFromPreviews([], S)).toEqual(S));
  it("8 the new flow is picked when no old flow is active, old ones stay preferred until moved", () => {
    const managed = { id: "m", item_id: null, system: "services", def };
    const oldF = { id: "o", item_id: null, system: "services", def: { ...def, priority: 100 } };
    expect(selectFlow([managed], { item_id: null, system: "services" }, inp())?.flow.id).toBe("m");
    expect(selectFlow([managed, oldF], { item_id: null, system: "services" }, inp())?.flow.id).toBe("o");
  });
  it("settings are clamped to safe values", () => expect(cleanFollowup({ wait_minutes: -5, max_reminders: 99 })).toMatchObject({ wait_minutes: 1, max_reminders: 10 }));
});

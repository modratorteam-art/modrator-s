import { describe, expect, it } from "vitest";
import { finalizeIntent, canActOnIntent, unavailableEvaluation, type RawIntent } from "./intent";
import { runWorkflow, validateDefinition, templateDefinition, MAX_NODE_VISITS_PER_EVENT, type WorkflowDefinition, type EngineInput } from "./workflow";
import { decideReply, draftStatus, filterCited } from "./response";

const raw = (intent: string, confidence: number, evidence = ["a", "b"]): RawIntent =>
  ({ primary: { intent, confidence }, sub: [], alternatives: [], evidence, missing: [], conflicts: [], next: null });
const inp = (o: Partial<EngineInput> = {}): EngineInput =>
  ({ eventId: "e1", eventType: "customer_message", message: "", intent: { primary_intent: "ask_price", state: "likely", confidence: 0.8, missing_info: [] }, ...o });

describe("Intent engine", () => {
  it("detects intent change and keeps previous", () => {
    const first = finalizeIntent(raw("ask_price", 0.7), [], "t");
    const second = finalizeIntent(raw("cancel_order", 0.9), [{ primary_intent: first.primary_intent, confidence: 0.7, state: first.state }], "t");
    expect(first.changed).toBe(false);
    expect(second.changed).toBe(true);
    expect(second.previous_intent).toBe("ask_price");
  });
  it("needs enough evidence to confirm; conflicts lower certainty", () => {
    expect(finalizeIntent(raw("x", 0.95, ["only one"]), [], "t").state).toBe("likely");
    expect(finalizeIntent(raw("x", 0.95), [], "t").state).toBe("confirmed");
    expect(finalizeIntent({ ...raw("x", 0.95), conflicts: ["c"] }, [], "t").state).not.toBe("confirmed");
    expect(finalizeIntent(raw("x", 0.1), [], "t").state).toBe("undetermined");
  });
  it("never acts on sensitive intent without verified state", () => {
    const e = finalizeIntent(raw("cancel_order", 0.99), [], "t");
    expect(canActOnIntent(e, false)).toBe(false);
    expect(canActOnIntent(e, true)).toBe(true);
  });
  it("unavailable provider produces no fake analysis", () => {
    const e = unavailableEvaluation([], "no key");
    expect(e.primary_intent).toBeNull();
    expect(e.provider).toBe("unavailable");
  });
});

describe("Workflow engine", () => {
  const def = templateDefinition();
  const st = { current: def.start, stepCount: 0, budget: 50, context: {} };
  it("template is valid", () => expect(validateDefinition(def)).toEqual([]));
  it("transitions when condition holds and drafts a reply", () => {
    const r = runWorkflow(def, st, inp(), false);
    expect(r.status).toBe("waiting");
    expect(r.current).toBe("انتظار");
    expect(r.effects.map((e) => e.action.type)).toEqual(["draft_reply"]);
  });
  it("takes a different branch when condition fails", () => {
    const r = runWorkflow(def, st, inp({ intent: { primary_intent: "x", state: "possible", confidence: 0.3, missing_info: [] } }), false);
    expect(r.effects.map((e) => e.action.type)).toEqual(["request_human"]);
  });
  it("rejects transition when no condition matches", () => {
    const d: WorkflowDefinition = { start: "s", nodes: [{ id: "s", type: "start", label: "" }, { id: "e", type: "exit", label: "" }],
      transitions: [{ id: "t", from: "s", to: "e", priority: 1, conditions: [{ field: "intent", op: "eq", value: "goodbye" }] }] };
    const r = runWorkflow(d, { current: "s", stepCount: 0, budget: 10, context: {} }, inp(), false);
    expect(r.status).toBe("waiting");
    expect(r.current).toBe("s");
    expect(r.steps[0]?.outcome).toBe("no_transition");
  });
  it("waits then resumes on a new event, moving between loops", () => {
    const waiting = runWorkflow(def, st, inp(), false);
    const resumed = runWorkflow(def, { ...st, current: waiting.current, stepCount: waiting.stepCount }, inp({ eventId: "e2", intent: { primary_intent: "goodbye", state: "likely", confidence: 0.9, missing_info: [] } }), true);
    expect(resumed.status).toBe("completed");
  });
  it("hands off to another flow", () => {
    const d: WorkflowDefinition = { start: "s", nodes: [{ id: "s", type: "start", label: "" }, { id: "g", type: "goto_flow", label: "", target_flow_id: "f2" }],
      transitions: [{ id: "t", from: "s", to: "g", priority: 1, conditions: [] }] };
    const r = runWorkflow(d, { current: "s", stepCount: 0, budget: 10, context: {} }, inp(), false);
    expect(r.status).toBe("handoff");
    expect(r.handoffFlowId).toBe("f2");
  });
  it("stops infinite loops and enforces budget", () => {
    const d: WorkflowDefinition = { start: "a", nodes: [{ id: "a", type: "start", label: "" }, { id: "b", type: "action", label: "" }, { id: "x", type: "exit", label: "" }],
      transitions: [{ id: "1", from: "a", to: "b", priority: 1, conditions: [] }, { id: "2", from: "b", to: "a", priority: 1, conditions: [] }, { id: "3", from: "b", to: "x", priority: 2, conditions: [{ field: "intent", op: "eq", value: "never" }] }] };
    const r = runWorkflow(d, { current: "a", stepCount: 0, budget: 100, context: {} }, inp(), false);
    expect(r.status).toBe("failed");
    expect(r.steps.length).toBeLessThanOrEqual(MAX_NODE_VISITS_PER_EVENT * 2);
    const b = runWorkflow(d, { current: "a", stepCount: 3, budget: 3, context: {} }, inp(), false);
    expect(b.error).toContain("ميزانية");
  });
  it("effects carry per-event idempotency keys", () => {
    const a = runWorkflow(def, st, inp(), false);
    const b = runWorkflow(def, st, inp(), false);
    expect(a.effects[0]?.idempotencyKey).toBe(b.effects[0]?.idempotencyKey);
  });
  it("validation catches broken flows and unknown actions", () => {
    const bad = { start: "z", nodes: [{ id: "a", type: "action", label: "", actions: [{ type: "run_sql" }] }], transitions: [] } as unknown as WorkflowDefinition;
    const errs = validateDefinition(bad);
    expect(errs.some((e) => e.includes("run_sql"))).toBe(true);
    expect(errs.some((e) => e.includes("البداية"))).toBe(true);
  });
});

describe("Response engine", () => {
  const base = { systemAutoReply: true, conversationPaused: false, providerAvailable: true,
    intent: { primary_intent: "ask_price", confidence: 0.9, state: "confirmed", missing_info: [], conflicts: [] },
    sources: [{ id: "item:1", kind: "item" as const, title: "t", body: "b" }] };
  it("auto only when confident and enabled; never 'sent'", () => {
    expect(decideReply(base).mode).toBe("auto");
    expect(draftStatus("auto")).toBe("approved");
    expect(decideReply({ ...base, systemAutoReply: false }).mode).toBe("review");
  });
  it("asks a clarifying question instead of stopping when the request is unclear", () => {
    for (const d of [
      decideReply({ ...base, intent: { ...base.intent, missing_info: ["الموعد"] } }),
      decideReply({ ...base, intent: { ...base.intent, confidence: 0.2 } }),
      decideReply({ ...base, intent: { ...base.intent, primary_intent: null } }),
      decideReply({ ...base, sources: [] }),
    ]) { expect(d.generate).toBe(true); expect(d.clarify).toBe(true); }
  });
  it("still holds on conflicts and when no provider", () => {
    expect(decideReply({ ...base, intent: { ...base.intent, conflicts: ["x"] } }).mode).toBe("held");
    expect(decideReply({ ...base, providerAvailable: false }).mode).toBe("held");
  });
  it("per-conversation pause wins over system auto-reply", () => {
    expect(decideReply({ ...base, conversationPaused: true }).mode).toBe("human");
  });
  it("drops invented citations", () => {
    expect(filterCited(base.sources, ["item:1", "item:999"]).map((s) => s.id)).toEqual(["item:1"]);
  });
});

import { describe, expect, it } from "vitest";
import { applyInOrder, canHandoff, runWorkflow, selectFlow, shouldLeaveFlow, validateDefinition, WAIT_UNTIL_KEY, type EngineInput, type WorkflowDefinition } from "./index";

const intent = (p: string | null, extra: Partial<NonNullable<EngineInput["intent"]>> = {}) => ({ primary_intent: p, state: "confirmed", confidence: 0.9, missing_info: [], ...extra });
const inp = (o: Partial<EngineInput> = {}): EngineInput => ({ eventId: "e1", eventType: "customer_message", message: "", intent: intent("ask_price"), now: 1_000_000, ...o });
const st = (current: string, context: Record<string, string> = {}) => ({ current, stepCount: 0, budget: 100, context });

const flow = (priority: number, triggerIntent?: string): WorkflowDefinition => ({
  start: "s", priority,
  triggers: triggerIntent ? { conditions: [{ field: "intent", op: "eq", value: triggerIntent }] } : undefined,
  nodes: [{ id: "s", type: "start", label: "" }, { id: "x", type: "exit", label: "" }],
  transitions: [{ id: "t", from: "s", to: "x", priority: 1, conditions: [] }],
});

describe("flow selection", () => {
  it("picks the flow whose triggers match, then by priority", () => {
    const c = [
      { id: "general", item_id: null, system: "services", def: flow(1) },
      { id: "price", item_id: null, system: "services", def: flow(5, "ask_price") },
      { id: "cancel", item_id: null, system: "services", def: flow(0, "cancel") },
    ];
    expect(selectFlow(c, { item_id: null, system: "services" }, inp())!.flow.id).toBe("general");
    expect(selectFlow(c.slice(1), { item_id: null, system: "services" }, inp())!.flow.id).toBe("price");
    expect(selectFlow(c.slice(2), { item_id: null, system: "services" }, inp())).toBeNull();
  });
  it("never picks a flow from the other system", () => {
    const c = [{ id: "eco", item_id: null, system: "ecommerce", def: flow(1) }];
    expect(selectFlow(c, { item_id: null, system: "services" }, inp())).toBeNull();
    expect(canHandoff({ workspace_id: "w", system: "services" }, { workspace_id: "w", system: "ecommerce" })).toBe(false);
    expect(canHandoff({ workspace_id: "w", system: "services" }, { workspace_id: "w2", system: "services" })).toBe(false);
    expect(canHandoff({ workspace_id: "w", system: "services" }, { workspace_id: "w", system: "services" })).toBe(true);
  });
  it("leaves the flow when intent changes and triggers no longer hold", () => {
    const d = flow(1, "ask_price");
    expect(shouldLeaveFlow(d, inp({ intent: intent("cancel", { changed: true, previous_intent: "ask_price" }) }))).toBe(true);
    expect(shouldLeaveFlow(d, inp({ intent: intent("ask_price", { changed: false }) }))).toBe(false);
    expect(shouldLeaveFlow({ ...d, reevaluate_on_intent_change: false }, inp({ intent: intent("cancel", { changed: true }) }))).toBe(false);
  });
});

describe("conditions", () => {
  const d: WorkflowDefinition = {
    start: "s",
    nodes: [{ id: "s", type: "start", label: "" }, { id: "a", type: "exit", label: "" }, { id: "b", type: "exit", label: "" }, { id: "def", type: "exit", label: "" }],
    transitions: [
      { id: "or", from: "s", to: "a", priority: 1, match: "any", conditions: [{ field: "intent", op: "eq", value: "x" }, { field: "message", op: "contains", value: "سعر" }] },
      { id: "and", from: "s", to: "b", priority: 2, conditions: [{ field: "intent", op: "eq", value: "ask_price" }, { field: "confidence", op: "gte", value: "0.95" }] },
      { id: "d", from: "s", to: "def", priority: 0, is_default: true, conditions: [] },
    ],
  };
  it("OR matches any, AND needs all, default only when nothing else", () => {
    expect(runWorkflow(d, st("s"), inp({ message: "كم السعر" }), false).current).toBe("a");
    expect(runWorkflow(d, st("s"), inp({ intent: intent("ask_price", { confidence: 0.99 }) }), false).current).toBe("b");
    const r = runWorkflow(d, st("s"), inp(), false);
    expect(r.current).toBe("def");
    expect(r.steps[0]!.reason).toBe("الفرع الافتراضي");
  });
});

describe("loops, waits, guards", () => {
  const loop: WorkflowDefinition = {
    start: "s",
    nodes: [
      { id: "s", type: "start", label: "" },
      { id: "ask", type: "action", label: "", actions: [{ type: "set_context", key: "asked", value: "1" }], max_iterations: 3, loop_exit_to: "human" },
      { id: "w", type: "wait", label: "", timeout_minutes: 10, timeout_to: "human" },
      { id: "human", type: "action", label: "", actions: [{ type: "request_human" }] },
      { id: "end", type: "exit", label: "" },
    ],
    transitions: [
      { id: "1", from: "s", to: "ask", priority: 1, conditions: [] },
      { id: "2", from: "ask", to: "w", priority: 1, conditions: [] },
      { id: "3", from: "w", to: "end", priority: 1, conditions: [{ field: "intent", op: "eq", value: "done" }] },
      { id: "4", from: "w", to: "ask", priority: 2, conditions: [] },
      { id: "5", from: "human", to: "end", priority: 1, conditions: [] },
    ],
  };
  it("is valid", () => expect(validateDefinition(loop)).toEqual([]));
  it("loop repeats then exits via its limit", () => {
    let r = runWorkflow(loop, st("s"), inp(), false);
    for (let i = 0; i < 3; i++) {
      expect(r.status).toBe("waiting");
      r = runWorkflow(loop, { current: r.current, stepCount: r.stepCount, budget: 100, context: r.context }, inp({ eventId: `e${i + 2}` }), true);
    }
    expect(r.steps.some((s) => s.outcome === "loop_exhausted")).toBe(true);
    expect(r.status).toBe("completed");
    expect(r.effects.some((e) => e.action.type === "request_human")).toBe(true);
  });
  it("loop stops on its exit condition", () => {
    const r1 = runWorkflow(loop, st("s"), inp(), false);
    const r2 = runWorkflow(loop, { ...st(r1.current, r1.context) }, inp({ eventId: "e2", intent: intent("done") }), true);
    expect(r2.status).toBe("completed");
    expect(r2.current).toBe("end");
  });
  it("waits, then resumes on a new event", () => {
    const r1 = runWorkflow(loop, st("s"), inp(), false);
    expect(r1.status).toBe("waiting");
    expect(r1.current).toBe("w");
    const r2 = runWorkflow(loop, st("w", r1.context), inp({ eventId: "e2" }), true);
    expect(r2.steps[0]!.node_id).toBe("w");
    expect(r2.steps[0]!.outcome).toBe("transition");
  });
  it("timeout only fires once due", () => {
    const r1 = runWorkflow(loop, st("s"), inp(), false);
    expect(Number(r1.context[WAIT_UNTIL_KEY])).toBe(1_000_000 + 600_000);
    const early = runWorkflow(loop, st("w", r1.context), inp({ eventType: "timeout", now: 1_100_000 }), true);
    expect(early.steps).toHaveLength(0);
    const due = runWorkflow(loop, st("w", r1.context), inp({ eventType: "timeout", now: 2_000_000 }), true);
    expect(due.steps[0]!.outcome).toBe("timeout");
    expect(due.effects.map((e) => e.action.type)).toEqual(["request_human"]);
  });
  it("same event yields same idempotency keys (no duplicate actions)", () => {
    const a = runWorkflow(loop, st("s"), inp(), false).effects.map((e) => e.idempotencyKey);
    const b = runWorkflow(loop, st("s"), inp(), false).effects.map((e) => e.idempotencyKey);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
  });
  it("stops an infinite loop safely", () => {
    const bad: WorkflowDefinition = {
      start: "s",
      nodes: [{ id: "s", type: "start", label: "" }, { id: "a", type: "decision", label: "" }, { id: "b", type: "decision", label: "" }, { id: "x", type: "exit", label: "" }],
      transitions: [
        { id: "1", from: "s", to: "a", priority: 1, conditions: [] },
        { id: "2", from: "a", to: "b", priority: 1, conditions: [] },
        { id: "3", from: "b", to: "a", priority: 1, conditions: [] },
        { id: "4", from: "b", to: "x", priority: 2, conditions: [{ field: "intent", op: "eq", value: "never" }] },
      ],
    };
    const r = runWorkflow(bad, st("s"), inp(), false);
    expect(r.status).toBe("failed");
    expect(r.error).toMatch(/حلقة|الحد/);
  });
  it("fails safely when a loop limit has no exit step", () => {
    const d: WorkflowDefinition = { ...loop, nodes: loop.nodes.map((n) => (n.id === "ask" ? { ...n, loop_exit_to: undefined } : n)) };
    let r = runWorkflow(d, st("s"), inp(), false);
    for (let i = 0; i < 3; i++) r = runWorkflow(d, { current: r.current, stepCount: r.stepCount, budget: 100, context: r.context }, inp({ eventId: `e${i}` }), true);
    expect(r.status).toBe("failed");
  });
});

describe("action failure", () => {
  it("stops at the failed action; dependents never run", async () => {
    const ran: string[] = [];
    const r = await applyInOrder(["a", "b", "c"], async (e) => { if (e === "b") throw new Error("boom"); ran.push(e); });
    expect(ran).toEqual(["a"]);
    expect(r.failed?.effect).toBe("b");
    expect(r.applied).toBe(1);
  });
});

// Automatic timeouts: due / not due / repeated sweeps / concurrent sweeps / paused or stopped runs.
import { describe, expect, it } from "vitest";
import { runDueTimeouts } from "./engine.server";
import { isTimeoutDue, runWorkflow, WAIT_UNTIL_KEY, type WorkflowDefinition } from "@/core/workflow";

type Row = Record<string, unknown>;
function fakeDb(executions: Row[]) {
  const steps: Row[] = [];
  const from = (table: string) => {
    let rows = table === "workflow_executions" ? [...executions] : [];
    const q: Record<string, unknown> = {};
    Object.assign(q, {
      select: () => q, order: () => q,
      eq: (k: string, v: unknown) => { rows = rows.filter((r) => r[k] === v); return q; },
      limit: (n: number) => { rows = rows.slice(0, n); return q; },
      insert: (r: Row) => { steps.push(r); return Promise.resolve({ data: null, error: null }); },
      then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
    });
    return q;
  };
  return { db: { from } as never, steps };
}
const past = String(Date.now() - 60_000);
const future = String(Date.now() + 600_000);
const ex = (id: string, status: string, until: string | null): Row => ({ id, workspace_id: "w", system: "services", conversation_id: `c-${id}`, current_node: "w", status, context: until ? { [WAIT_UNTIL_KEY]: until } : {} });
const provider = { name: "x", available: () => false } as never;

/** Simulates engine_events' unique dedupe key + atomic claim. */
function claimer() {
  const claimed = new Set<string>(); const calls: string[] = [];
  const process = async (_c: string, key: string) => {
    await Promise.resolve();
    if (claimed.has(key)) return { duplicate: true };
    claimed.add(key); calls.push(key);
    return { workflow: { status: "completed", error: null } };
  };
  return { process, calls };
}

describe("automatic workflow timeouts", () => {
  it("fires only due waiting runs and logs check time + result", async () => {
    const { db, steps } = fakeDb([ex("due", "waiting", past), ex("early", "waiting", future), ex("none", "waiting", null)]);
    const c = claimer();
    const r = await runDueTimeouts(db, null, provider, { process: c.process, source: "scheduler" });
    expect(r.due).toBe(1);
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0]).toContain("timeout:due:");
    expect(steps[0]).toMatchObject({ execution_id: "due", outcome: "timeout_checked" });
    expect((steps[0]!["result"] as Row)["checked_at"]).toBeTruthy();
    expect((steps[0]!["result"] as Row)["source"]).toBe("scheduler");
  });
  it("repeated sweeps process the same deadline once", async () => {
    const { db } = fakeDb([ex("due", "waiting", past)]);
    const c = claimer();
    await runDueTimeouts(db, null, provider, { process: c.process });
    const r2 = await runDueTimeouts(db, null, provider, { process: c.process });
    expect(c.calls).toHaveLength(1);
    expect(r2.skipped).toBe(1);
  });
  it("two concurrent sweeps process the run once", async () => {
    const { db } = fakeDb([ex("due", "waiting", past)]);
    const c = claimer();
    const [a, b] = await Promise.all([runDueTimeouts(db, null, provider, { process: c.process }), runDueTimeouts(db, null, provider, { process: c.process })]);
    expect(c.calls).toHaveLength(1);
    expect(a.fired + b.fired).toBe(1);
    expect(a.skipped + b.skipped).toBe(1);
  });
  it("never touches paused (manual takeover), stopped or completed runs", async () => {
    const { db } = fakeDb([ex("p", "paused", past), ex("s", "stopped", past), ex("d", "completed", past), ex("f", "failed", past)]);
    const c = claimer();
    const r = await runDueTimeouts(db, null, provider, { process: c.process });
    expect(r.due).toBe(0);
    expect(c.calls).toHaveLength(0);
    expect(isTimeoutDue("paused", { [WAIT_UNTIL_KEY]: past }, Date.now())).toBe(false);
  });
  it("records errors in the run log without stopping other runs", async () => {
    const { db, steps } = fakeDb([ex("a", "waiting", past), ex("b", "waiting", past)]);
    let n = 0;
    const r = await runDueTimeouts(db, null, provider, { process: async () => { if (n++ === 0) throw new Error("boom"); return { workflow: { status: "completed", error: null } }; } });
    expect(r.errors).toEqual(["boom"]);
    expect(r.fired).toBe(1);
    expect(steps.map((s) => s["outcome"])).toEqual(["timeout_error", "timeout_checked"]);
  });
  it("stops safely when the timeout step is missing", () => {
    const def: WorkflowDefinition = { start: "w", nodes: [{ id: "w", type: "wait", label: "", timeout_minutes: 1 }, { id: "x", type: "exit", label: "" }], transitions: [{ id: "t", from: "w", to: "x", priority: 1, conditions: [] }] };
    const r = runWorkflow(def, { current: "w", stepCount: 0, budget: 10, context: { [WAIT_UNTIL_KEY]: "1" } }, { eventId: "e", eventType: "timeout", message: "", intent: null, now: 10 }, true);
    expect(r.status).toBe("failed");
    expect(r.steps[0]!.outcome).toBe("timeout");
  });
});

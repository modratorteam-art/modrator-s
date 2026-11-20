// Human intervention + intent correction against an in-memory fake DB (no network).
import { describe, expect, it } from "vitest";
import { manualReply, reviewIntent } from "./engine.server";

type Row = Record<string, unknown>;
function fakeDb(tables: Record<string, Row[]>) {
  const writes: { table: string; op: string; row: Row }[] = [];
  const from = (table: string) => {
    let rows = [...(tables[table] ?? [])];
    let op = "select"; let payload: Row = {};
    const q: Record<string, unknown> = {};
    const chain = (f: (r: Row[]) => Row[]) => { rows = f(rows); return q; };
    Object.assign(q, {
      select: () => q,
      eq: (k: string, v: unknown) => chain((r) => r.filter((x) => x[k] === v)),
      neq: (k: string, v: unknown) => chain((r) => r.filter((x) => x[k] !== v)),
      in: (k: string, v: unknown[]) => chain((r) => r.filter((x) => v.includes(x[k]))),
      order: () => q,
      limit: (n: number) => chain((r) => r.slice(0, n)),
      insert: (p: Row) => { op = "insert"; payload = { id: `${table}-new`, ...p }; writes.push({ table, op, row: payload }); return q; },
      update: (p: Row) => { op = "update"; payload = p; return q; },
      maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: op === "insert" ? payload : rows[0], error: null }),
      then: (res: (v: unknown) => void) => {
        if (op === "update") writes.push({ table, op, row: payload });
        res({ data: rows, error: null });
      },
    });
    return q;
  };
  return { db: { from } as never, writes };
}

const scope = { workspace_id: "ws1", system: "services" };
const base = () => ({
  conversations: [{ id: "c1", ...scope, item_id: "i1", auto_reply_paused: false, status: "open" }],
  intent_evaluations: [{ id: "ev-latest", ...scope, conversation_id: "c1", primary_intent: "ask_price" }],
  workflow_executions: [],
  messages: [{ id: "m1", conversation_id: "c1", direction: "inbound", body: "بكم؟" }],
  learning_cases: [],
});

describe("human intervention", () => {
  it("links the manual reply and learning case to the latest evaluation, pending review", async () => {
    const { db, writes } = fakeDb(base());
    const r = await manualReply(db, "u1", { conversationId: "c1", body: "السعر 100", reason: "عميل مهم" });
    const draft = writes.find((w) => w.table === "reply_drafts")!.row;
    const lc = writes.find((w) => w.table === "learning_cases")!.row;
    expect(draft["intent_evaluation_id"]).toBe("ev-latest");
    expect(lc["intent_evaluation_id"]).toBe("ev-latest");
    expect(lc["review_status"]).toBe("pending");
    expect(r.learningId).toBeTruthy();
    // approved knowledge is never touched
    expect(writes.some((w) => w.table === "item_knowledge")).toBe(false);
  });

  it("intent correction is append-only and records the reviewer", async () => {
    const { db, writes } = fakeDb(base());
    await reviewIntent(db, "u1", { evaluationId: "ev-latest", correctedIntent: "book_service", note: "طلب حجز" });
    const rv = writes.find((w) => w.table === "intent_reviews")!.row;
    expect(rv).toMatchObject({ reviewer_id: "u1", estimated_intent: "ask_price", note: "طلب حجز", evaluation_id: "ev-latest" });
    expect(writes.some((w) => w.table === "intent_evaluations")).toBe(false);
  });

  it("rejects an evaluation the caller cannot see (RLS returns nothing)", async () => {
    const { db } = fakeDb({ ...base(), intent_evaluations: [] });
    await expect(reviewIntent(db, "u2", { evaluationId: "ev-latest", correctedIntent: "book_service", note: null })).rejects.toThrow();
  });
});

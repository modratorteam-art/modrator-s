import { describe, expect, it, vi } from "vitest";
import { processEvent } from "./engine.server";
import { INTENT_RULES_VERSION, intentInputHash } from "@/core/intent";
import { deliverDraft, attemptDelivery } from "./channels.server";

type Row = Record<string, unknown>;
/** Stateful fake exercising the real orchestration, including unique registration and atomic claims. */
function database(history: Row[], paused = false) {
  const tables: Record<string, Row[]> = {
    conversations: [{ id: "c1", workspace_id: "w1", system: "services", auto_reply_paused: paused, status: "open", item_id: null, customer_id: null }, { id: "other", auto_reply_paused: false }],
    messages: history.map((m, i) => ({ id: `m${i}`, conversation_id: "c1", created_at: String(i).padStart(4, "0"), ...m })),
    system_settings: [{ workspace_id: "w1", system: "services", auto_reply_enabled: true, ai_language: "ar", ai_tone: "friendly" }],
    intent_evaluations: [], workflow_executions: [], engine_events: [], reply_drafts: [], guidance_decisions: [],
  };
  let sequence = 0;
  const from = (name: string) => {
    tables[name] ??= [];
    let filters: ((row: Row) => boolean)[] = [], mutation: Row | undefined, inserted: Row | undefined, duplicate = false;
    let start = 0, end = Infinity;
    const orders: { key: string; ascending: boolean }[] = [];
    const q = {
      select: (_columns?: string) => q,
      eq: (key: string, value: unknown) => { filters.push((r) => r[key] === value); return q; },
      neq: (key: string, value: unknown) => { filters.push((r) => r[key] !== value); return q; },
      in: (key: string, values: unknown[]) => { filters.push((r) => values.includes(r[key])); return q; },
      not: (key: string, _op: string, value: unknown) => { filters.push((r) => r[key] !== value); return q; },
      order: (key: string, opts: { ascending: boolean }) => { orders.push({ key, ascending: opts.ascending }); return q; },
      limit: (n: number) => { end = n; return q; },
      range: (a: number, b: number) => { start = a; end = b + 1; return q; },
      insert: (row: Row) => {
        duplicate = name === "engine_events" && (tables[name] ?? []).some((r) => r["dedupe_key"] === row["dedupe_key"]);
        if (!duplicate) { inserted = { id: `new${sequence++}`, status: "received", attempts: 0, ...row }; tables[name]?.push(inserted); }
        return q;
      },
      update: (row: Row) => { mutation = row; return q; },
      single: () => Promise.resolve(result(true)), maybeSingle: () => Promise.resolve(result(true)),
      then: (resolve: (r: unknown) => void) => Promise.resolve(result(false)).then(resolve),
    };
    const result = (single: boolean) => {
      if (duplicate) return { data: null, error: { code: "23505", message: "duplicate" } };
      let rows = inserted ? [inserted] : (tables[name] ?? []).filter((r) => filters.every((f) => f(r)));
      rows = [...rows].sort((a, b) => { for (const order of orders) { const c = String(a[order.key]).localeCompare(String(b[order.key])); if (c) return order.ascending ? c : -c; } return 0; }).slice(start, end);
      if (mutation) rows.forEach((r) => Object.assign(r, mutation));
      return { data: single ? rows[0] ?? null : rows, error: null };
    };
    return q;
  };
  return { db: { from } as never, tables };
}
const inbound = { direction: "inbound", body: "السلام عليكم" };
const outbound = { direction: "outbound", body: "وعليكم السلام" };
const args = (messageId: string, key = "event1") => ({ conversationId: "c1", eventType: "test_message" as const, text: "السلام عليكم", messageId, dedupeKey: key });
const provider = () => ({ name: "test", available: () => true, evaluate: vi.fn(async () => { throw new Error("unexpected paid classification"); }) });
describe("repetition engine integration", () => {
  it("first repeat creates only a clarification, with no AI or greeting cards", async () => {
    const { db, tables } = database([inbound, outbound, inbound]); const ai = provider();
    const result = await processEvent(db, null, args("m2"), ai);
    expect(ai.evaluate).not.toHaveBeenCalled();
    expect(result).toMatchObject({ drafts: [expect.any(String)], repetition: { decision: "clarify" } });
    expect(tables["reply_drafts"]).toHaveLength(1);
    expect(tables["reply_drafts"]?.[0]).toMatchObject({ mode: "auto", node_id: "repetition", attachments: [], sources: [] });
    expect(tables["reply_drafts"]?.[0]?.["body"]).not.toBe(outbound.body);
    expect(tables["conversations"]?.[0]?.["auto_reply_paused"]).toBe(false);
    expect(tables["workflow_executions"]).toHaveLength(0);
  });
  it("continued repetition holds just this conversation without a third reply or AI", async () => {
    const { db, tables } = database([inbound, outbound, inbound, outbound, inbound]); const ai = provider();
    tables["workflow_executions"]?.push({ conversation_id: "c1", status: "waiting" });
    const result = await processEvent(db, null, args("m4"), ai);
    expect(ai.evaluate).not.toHaveBeenCalled(); expect(result).toMatchObject({ drafts: [], repetition: { decision: "hold" } });
    expect(tables["reply_drafts"]?.[0]).toMatchObject({ mode: "held", body: "", hold_reason: "تكرار العميل لنفس الرسالة دون تفاعل — تم إيقاف الرد" });
    expect(tables["conversations"]?.[0]).toMatchObject({ auto_reply_paused: true, status: "open" });
    expect(tables["conversations"]?.[1]?.["auto_reply_paused"]).toBe(false);
    expect(tables["workflow_executions"]?.[0]?.["status"]).toBe("paused");
    await processEvent(db, null, args("m4", "next-event"), ai);
    expect(tables["reply_drafts"]).toHaveLength(1); expect(ai.evaluate).not.toHaveBeenCalled();
  });
  it("held conversation skips timeout processing as well", async () => {
    const { db, tables } = database([], true); const ai = provider();
    const result = await processEvent(db, null, { conversationId: "c1", eventType: "timeout", dedupeKey: "timeout1" }, ai);
    expect(result).toMatchObject({ drafts: [] }); expect(tables["reply_drafts"]).toHaveLength(0); expect(ai.evaluate).not.toHaveBeenCalled();
  });
  it("blocks an engine draft even when approved manually after hold", async () => {
    const { db, tables } = database([], true);
    tables["reply_drafts"]?.push({ id: "d1", origin: "engine", status: "approved", conversations: { auto_reply_paused: true, is_test: true, channel: "messenger" } });
    expect(await deliverDraft(db, "d1")).toEqual({ status: "held" });
    expect(tables["messages"]).toHaveLength(0);
  });
  it("blocks queued delivery retries after hold", async () => {
    const { db, tables } = database([], true);
    tables["outbound_deliveries"] = [{ id: "delivery1", reply_draft_id: "d1", status: "retry" }];
    tables["reply_drafts"]?.push({ id: "d1", origin: "engine", conversations: { auto_reply_paused: true } });
    expect(await attemptDelivery(db, "delivery1")).toEqual({ status: "held" });
    expect(tables["outbound_deliveries"]?.[0]?.["status"]).toBe("retry");
  });
  it("without an explicit message ID excludes the latest current inbound", async () => {
    const { db, tables } = database([inbound, outbound, inbound]); const ai = provider();
    await processEvent(db, null, { conversationId: "c1", eventType: "customer_message", text: "السلام عليكم", dedupeKey: "no-id" }, ai);
    expect(tables["reply_drafts"]?.[0]?.["mode"]).toBe("auto"); expect(ai.evaluate).not.toHaveBeenCalled();
  });
  it("concurrent redelivery of one event creates one clarification", async () => {
    const { db, tables } = database([inbound, outbound, inbound]); const ai = provider();
    await Promise.all([processEvent(db, null, args("m2"), ai), processEvent(db, null, args("m2"), ai)]);
    expect(tables["reply_drafts"]).toHaveLength(1); expect(tables["engine_events"]).toHaveLength(1);
  });
  it("uses history before the current persisted inbound, excluding future messages", async () => {
    const { db, tables } = database([inbound, outbound, inbound, outbound, inbound]); const ai = provider();
    await processEvent(db, null, args("m2"), ai);
    expect(tables["reply_drafts"]?.[0]?.["mode"]).toBe("auto");
  });
  it("paginates the real transcript beyond 500 messages", async () => {
    const filler = Array.from({ length: 501 }, () => ({ direction: "inbound", body: "سؤال قديم" }));
    const { db, tables } = database([...filler, inbound, outbound, inbound]); const ai = provider();
    await processEvent(db, null, args("m503"), ai);
    expect(tables["reply_drafts"]?.[0]?.["mode"]).toBe("auto"); expect(ai.evaluate).not.toHaveBeenCalled();
  });
  it("unanswered repeat retains situations and needs through the actual dedupe path", async () => {
    const { db, tables } = database([inbound, inbound]); const ai = provider();
    tables["intent_evaluations"]?.push({ id: "eval1", conversation_id: "c1", created_at: "0", primary_intent: "greeting", sub_intents: [], alternatives: [], confidence: 0.9, state: "confirmed", evidence: [], missing_info: [], conflicts: [], contradicting_evidence: [], needs_human: false, signals: [], provider: "test", rules_version: INTENT_RULES_VERSION, input_hash: intentInputHash("services", "السلام عليكم", null, null), situations: [{ id: "s1", name: "ترحيب", explicit: true }], needs: [], general_intent: "greeting", message_intent: "greeting", item_id: null });
    tables["workflow_executions"]?.push({ id: "exec1", conversation_id: "c1", status: "paused" });
    const result = await processEvent(db, null, args("m1"), ai);
    expect(result).toMatchObject({ intent: { provider: "dedupe", situations: [{ id: "s1", name: "ترحيب", explicit: true }], general_intent: "greeting", message_intent: "greeting" } });
    expect(tables["intent_evaluations"]?.at(-1)?.["situations"]).toEqual([{ id: "s1", name: "ترحيب", explicit: true }]);
    expect(ai.evaluate).not.toHaveBeenCalled();
  });
});
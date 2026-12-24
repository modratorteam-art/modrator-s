import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
const prepare = vi.fn();
const finalize = vi.fn();
const deliver = vi.fn();
vi.mock("./defined-cards-pipeline.server", () => ({
  runDefinedCardsPipeline: (...a: unknown[]) => run(...a),
  prepareDefinedCardsDraft: (...a: unknown[]) => prepare(...a),
  finalizeDefinedCardsDraft: (...a: unknown[]) => finalize(...a),
}));
vi.mock("./channels.server", () => ({ deliverDraft: (...a: unknown[]) => deliver(...a) }));
import { autoReply } from "./auto-reply.server";

type Row = Record<string, any>;
/** Tiny in-memory stand-in for the tables the automatic reply touches. */
function fakeDb(
  t: Record<string, Row[]>,
  beforeUpdate?: (table: string, rows: Row[], payload: Row) => void,
) {
  const from = (name: string) => {
    const rows = (t[name] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    let order: { key: string; ascending: boolean } | null = null;
    let maxRows: number | null = null;
    const hit = () => {
      const out = rows.filter((r) => filters.every((x) => x(r)));
      const o = order;
      if (o)
        out.sort(
          (a, b) => String(a[o.key]).localeCompare(String(b[o.key])) * (o.ascending ? 1 : -1),
        );
      return maxRows === null ? out : out.slice(0, maxRows);
    };
    const exec = () => {
      if (op === "insert") {
        if (
          name === "auto_reply_executions" &&
          rows.some((r) => r["idempotency_key"] === payload["idempotency_key"])
        )
          return { data: null, error: { code: "23505", message: "dup" } };
        const row = {
          id: `${name}-${rows.length + 1}`,
          ...(name === "auto_reply_executions" ? { created_at: new Date().toISOString() } : {}),
          ...payload,
        };
        rows.push(row);
        return { data: row, error: null };
      }
      if (op === "update") {
        // Supabase UPDATE ... SELECT returns only rows matching the filters before mutation.
        beforeUpdate?.(name, rows, payload);
        const matched = hit();
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, count: matched.length, error: null };
      }
      return { data: hit(), count: hit().length, error: null };
    };
    const q: any = {
      select: () => q,
      insert: (p: Row) => {
        op = "insert";
        payload = p;
        return q;
      },
      update: (p: Row) => {
        op = "update";
        payload = p;
        return q;
      },
      eq: (k: string, v: unknown) => {
        filters.push((r) => r[k] === v);
        return q;
      },
      neq: (k: string, v: unknown) => {
        filters.push((r) => r[k] !== v);
        return q;
      },
      in: (k: string, v: unknown[]) => {
        filters.push((r) => v.includes(r[k]));
        return q;
      },
      gt: (k: string, v: any) => {
        filters.push((r) => r[k] > v);
        return q;
      },
      lt: (k: string, v: any) => {
        filters.push((r) => r[k] < v);
        return q;
      },
      order: (key: string, opts: { ascending: boolean }) => {
        order = { key, ascending: opts.ascending };
        return q;
      },
      limit: (n: number) => {
        maxRows = n;
        return q;
      },
      maybeSingle: async () => {
        const r = exec();
        return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
      },
      single: async () => {
        const r = exec();
        return { ...r, data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data };
      },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve(exec()).then(res, rej),
    };
    return q;
  };
  return { from } as any;
}
const base = (autoReplyEnabled: boolean, convStatus = "open") =>
  ({
    conversations: [{ id: "c1", workspace_id: "w1", system: "ecommerce", status: convStatus }],
    workspaces: [{ id: "w1", auto_reply_enabled: autoReplyEnabled }],
    messages: [
      {
        id: "m1",
        conversation_id: "c1",
        direction: "inbound",
        body: "بكام التيشيرت؟",
        created_at: "2026-11-30T10:00:00Z",
      },
    ],
  }) as Record<string, Row[]>;
const input = (messageId = "m1") => ({
  conversationId: "c1",
  messageId,
  receivedAt: new Date().toISOString(),
});
const result = (outcome: string) => ({
  outcome,
  intent: "product_inquiry",
  confidence: 0.9,
  primaryCard: "card_product_inquiry",
  helperCards: [],
  decision: "answer_inquiry",
  factPack: { prices: [], numbers: [], phones: [], trustedStatements: [], deliveryPromise: null },
  attachments: [],
  issues: [],
  totalMs: 5,
  orderCommitted: false,
  reply: "السعر 500 ج.م",
});
function stageFor(params: Row) {
  return {
    kind: "ready",
    messageId: params["messageId"],
    messageText: params["messageText"],
    messageCreatedAt: params["messageCreatedAt"],
    startedAt: Date.now() - 1,
    intent: "product_inquiry",
    confidence: 0.9,
    issues: [],
  };
}
function addCustomerMessages(t: Record<string, Row[]>, texts: string[]) {
  t["messages"]!.push(
    ...texts.map((body, index) => ({
      id: `m${index + 2}`,
      conversation_id: "c1",
      direction: "inbound",
      body,
      created_at: `2026-11-30T10:00:${String(index + 1).padStart(2, "0")}Z`,
    })),
  );
}

describe("automatic reply to real customers", () => {
  beforeEach(() => {
    run.mockReset();
    prepare.mockReset();
    prepare.mockImplementation(async (_db: unknown, params: Row) => stageFor(params));
    finalize.mockReset();
    finalize.mockImplementation(async () => result("reply"));
    deliver.mockReset();
    deliver.mockResolvedValue({ status: "accepted" });
  });

  it("skips when auto-reply is disabled", async () => {
    const t = base(false);
    expect((await autoReply(fakeDb(t), input())).status).toBe("skipped");
    expect(prepare).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
  it("sends the checked reply once when a version is live", async () => {
    const t = base(true);
    const db = fakeDb(t);
    expect((await autoReply(db, input())).status).toBe("sent");
    expect(prepare).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        workspaceId: "w1",
        conversationId: "c1",
        messageText: "بكام التيشيرت؟",
        mode: "live",
        recentMessages: [],
        messageId: "m1",
        messageCreatedAt: "2026-11-30T10:00:00Z",
      }),
    );
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize.mock.calls[0]?.[1]).toHaveLength(1);
    expect(t["manual_outbox"]?.[0]).toMatchObject({
      body: "السعر 500 ج.م",
      status: "approved",
      conversation_id: "c1",
    });
    expect((await autoReply(db, input())).status).toBe("duplicate");
    expect(deliver).toHaveBeenCalledTimes(1);
  });
  it("passes the latest 10 customer and system messages in chronological order", async () => {
    const t = base(true);
    const history = Array.from({ length: 12 }, (_, i) => ({
      id: `old-${i}`,
      conversation_id: "c1",
      direction: i % 2 ? "outbound" : "inbound",
      body: `رسالة ${i + 1}`,
      created_at: `2026-11-30T09:${String(40 + i).padStart(2, "0")}:00Z`,
    }));
    t["messages"] = [...history, ...t["messages"]!];
    await autoReply(fakeDb(t), input());
    const recentMessages = prepare.mock.calls[0]?.[1]?.recentMessages;
    expect(recentMessages).toHaveLength(10);
    expect(recentMessages[0]).toMatchObject({ body: "رسالة 3", direction: "inbound" });
    expect(recentMessages[9]).toMatchObject({ body: "رسالة 12", direction: "outbound" });
    expect(recentMessages.some((m: Row) => m["body"] === "بكام التيشيرت؟")).toBe(false);
  });
  it("never answers a conversation a staff member holds", async () => {
    expect((await autoReply(fakeDb(base(true, "needs_human")), input())).status).toBe(
      "skipped",
    );
    expect(prepare).not.toHaveBeenCalled();
  });
  it("drops the reply when a staff reply arrived while the AI was thinking", async () => {
    const t = base(true);
    prepare.mockImplementation(async (_db: unknown, params: Row) => {
      t["messages"]!.push({
        id: "m2",
        conversation_id: "c1",
        direction: "outbound",
        created_at: "2026-11-30T10:00:05Z",
      });
      return stageFor(params);
    });
    expect((await autoReply(fakeDb(t), input())).status).toBe("not_sent");
    expect(finalize).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
  it("drops the reply when the owner switched it off meanwhile", async () => {
    const t = base(true);
    prepare.mockImplementation(async (_db: unknown, params: Row) => {
      t["workspaces"]![0]!["auto_reply_enabled"] = false;
      return stageFor(params);
    });
    expect((await autoReply(fakeDb(t), input())).status).toBe("not_sent");
    expect(finalize).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
  it("hands a complaint to the team after telling the customer", async () => {
    const t = base(true);
    finalize.mockResolvedValue(result("human"));
    await autoReply(fakeDb(t), input());
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["conversations"]![0]!["status"]).toBe("needs_human");
  });
  it("claims the inbound event atomically when the same message is processed concurrently", async () => {
    const t = base(true);
    const db = fakeDb(t);
    const statuses = await Promise.all([autoReply(db, input()), autoReply(db, input())]);
    expect(statuses.map((value) => value.status).sort()).toEqual(["duplicate", "sent"]);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["manual_outbox"]).toHaveLength(1);
  });
  it("sends nothing when the run fails", async () => {
    const t = base(true);
    prepare.mockRejectedValue(new Error("رصيد غير كافٍ"));
    expect((await autoReply(fakeDb(t), input())).status).toBe("failed");
    expect(deliver).not.toHaveBeenCalled();
    expect(finalize).not.toHaveBeenCalled();
    expect(t["auto_reply_executions"]![0]!["status"]).toBe("failed");
  });

  it("waits on the first of two messages, then finalizes and sends once for both", async () => {
    const t = base(true);
    addCustomerMessages(t, ["ممكن صورتها"]);
    const db = fakeDb(t);
    expect((await autoReply(db, input("m1"))).status).toBe("waiting_draft");
    expect(t["auto_reply_executions"]![0]).toMatchObject({ status: "waiting_draft" });
    expect(finalize).not.toHaveBeenCalled();
    expect(t["manual_outbox"] ?? []).toHaveLength(0);
    expect(deliver).not.toHaveBeenCalled();

    expect((await autoReply(db, input("m2"))).status).toBe("sent");
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize.mock.calls[0]?.[1].map((stage: Row) => stage["messageId"])).toEqual(["m1", "m2"]);
    expect(t["manual_outbox"]).toHaveLength(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["auto_reply_executions"]?.map((row) => row["status"])).toEqual(["merged", "done"]);
    expect(t["auto_reply_executions"]?.[0]?.["result"]).toMatchObject({ outboxId: "manual_outbox-1" });
    expect(t["auto_reply_executions"]?.[1]?.["result"]).toMatchObject({ outboxId: "manual_outbox-1" });
  });

  it("merges four sequential customer messages into a single response", async () => {
    const t = base(true);
    addCustomerMessages(t, ["ممكن صورتها", "منصوره", "والمقاس كبير"]);
    const db = fakeDb(t);
    expect((await autoReply(db, input("m1"))).status).toBe("waiting_draft");
    expect((await autoReply(db, input("m2"))).status).toBe("waiting_draft");
    expect((await autoReply(db, input("m3"))).status).toBe("waiting_draft");
    expect(t["auto_reply_executions"]!.map((row) => row["status"])).toEqual([
      "waiting_draft",
      "waiting_draft",
      "waiting_draft",
    ]);
    expect((await autoReply(db, input("m4"))).status).toBe("sent");
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize.mock.calls[0]?.[1].map((stage: Row) => stage["messageId"])).toEqual([
      "m1",
      "m2",
      "m3",
      "m4",
    ]);
    expect(t["manual_outbox"]).toHaveLength(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["auto_reply_executions"]?.map((row) => row["status"])).toEqual([
      "merged",
      "merged",
      "merged",
      "done",
    ]);
  });

  it("cancels the batch when a staff reply arrives between customer messages", async () => {
    const t = base(true);
    addCustomerMessages(t, ["ممكن صورتها"]);
    const db = fakeDb(t);
    expect((await autoReply(db, input("m1"))).status).toBe("waiting_draft");
    t["messages"]!.push({
      id: "staff-1",
      conversation_id: "c1",
      direction: "outbound",
      body: "لحظة أراجع لك",
      created_at: "2026-11-30T10:00:02Z",
    });
    expect((await autoReply(db, input("m2"))).status).toBe("not_sent");
    expect(finalize).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
    expect(t["auto_reply_executions"]?.find((row) => row["idempotency_key"] === "auto-reply:m2")?.["status"]).toBe("skipped");
  });

  it("does not reclaim a waiting row another worker reserves before the atomic update", async () => {
    const t = base(true);
    t["auto_reply_executions"] = [
      {
        id: "already-claimed",
        workspace_id: "w1",
        conversation_id: "c1",
        action_type: "auto_reply",
        idempotency_key: "auto-reply:old",
        status: "waiting_draft",
        created_at: "2026-11-30T09:59:00Z",
        result: { stage: { kind: "ready", messageId: "old", messageText: "طلب سابق" } },
      },
    ];
    let raced = false;
    const db = fakeDb(t, (table, rows, payload) => {
      if (raced || table !== "auto_reply_executions" || payload["status"] !== "merging") return;
      const row = rows.find((item) => item["id"] === "already-claimed");
      if (row?.["status"] === "waiting_draft") {
        row["status"] = "merging";
        raced = true;
      }
    });
    expect((await autoReply(db, input("m1"))).status).toBe("sent");
    expect(raced).toBe(true);
    expect(finalize).toHaveBeenCalledTimes(1);
    expect(finalize.mock.calls[0]?.[1].map((stage: Row) => stage["messageId"])).toEqual(["m1"]);
    expect(t["auto_reply_executions"]?.filter((row) => row["idempotency_key"] === "auto-reply:old")).toHaveLength(1);
    expect(t["manual_outbox"]).toHaveLength(1);
    expect(deliver).toHaveBeenCalledTimes(1);
  });
});

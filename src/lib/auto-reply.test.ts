import { beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
const deliver = vi.fn();
vi.mock("./defined-cards-pipeline.server", () => ({
  runDefinedCardsPipeline: (...a: unknown[]) => run(...a),
}));
vi.mock("./channels.server", () => ({ deliverDraft: (...a: unknown[]) => deliver(...a) }));
import { autoReply } from "./auto-reply.server";

type Row = Record<string, any>;
/** Tiny in-memory stand-in for the tables the automatic reply touches. */
function fakeDb(t: Record<string, Row[]>) {
  const from = (name: string) => {
    const rows = (t[name] ??= []);
    const f: ((r: Row) => boolean)[] = [];
    let op: "select" | "insert" | "update" = "select";
    let payload: Row = {};
    let order: { key: string; ascending: boolean } | null = null;
    let maxRows: number | null = null;
    const hit = () => {
      const out = rows.filter((r) => f.every((x) => x(r)));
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
          name === "architecture_action_executions" &&
          rows.some((r) => r["idempotency_key"] === payload["idempotency_key"])
        )
          return { data: null, error: { code: "23505", message: "dup" } };
        const row = { id: `${name}-${rows.length + 1}`, ...payload };
        rows.push(row);
        return { data: row, error: null };
      }
      if (op === "update") {
        for (const r of hit()) Object.assign(r, payload);
        return { data: hit(), error: null };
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
        f.push((r) => r[k] === v);
        return q;
      },
      in: (k: string, v: unknown[]) => {
        f.push((r) => v.includes(r[k]));
        return q;
      },
      gt: (k: string, v: any) => {
        f.push((r) => r[k] > v);
        return q;
      },
      lt: (k: string, v: any) => {
        f.push((r) => r[k] < v);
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
      then: (res: (v: unknown) => unknown) => Promise.resolve(exec()).then(res),
    };
    return q;
  };
  return { from } as any;
}
const base = (versionStatus: string, convStatus = "open") =>
  ({
    conversations: [{ id: "c1", workspace_id: "w1", system: "ecommerce", status: convStatus }],
    architecture_versions: [{ id: "v1", workspace_id: "w1", status: versionStatus }],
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
const input = () => ({
  conversationId: "c1",
  messageId: "m1",
  receivedAt: new Date().toISOString(),
});
const result = (outcome: string) => ({
  versionId: "v1",
  outcome,
  intent: "product_inquiry",
  confidence: 0.9,
  issues: [],
  totalMs: 5,
  reply: "السعر 500 ج.م",
});

describe("automatic reply to real customers", () => {
  beforeEach(() => {
    run.mockReset();
    deliver.mockReset();
    deliver.mockResolvedValue({ status: "accepted" });
  });

  it("does nothing, and spends nothing, while no version is live", async () => {
    const t = base("draft");
    expect((await autoReply(fakeDb(t), input())).status).toBe("skipped");
    expect(run).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });
  it("sends the checked reply once when a version is live", async () => {
    const t = base("active");
    run.mockResolvedValue(result("reply"));
    const db = fakeDb(t);
    expect((await autoReply(db, input())).status).toBe("sent");
    expect(run).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        workspaceId: "w1",
        conversationId: "c1",
        messageText: "بكام التيشيرت؟",
        mode: "live",
        recentMessages: [],
        messageId: "m1",
        versionId: "v1",
      }),
    );
    expect(t["manual_outbox"]?.[0]).toMatchObject({
      body: "السعر 500 ج.م",
      status: "approved",
      conversation_id: "c1",
    });
    expect((await autoReply(db, input())).status).toBe("duplicate");
    expect(deliver).toHaveBeenCalledTimes(1);
  });
  it("passes the latest 10 customer and system messages in chronological order", async () => {
    const t = base("active");
    const history = Array.from({ length: 12 }, (_, i) => ({
      id: `old-${i}`,
      conversation_id: "c1",
      direction: i % 2 ? "outbound" : "inbound",
      body: `رسالة ${i + 1}`,
      created_at: `2026-11-30T09:${String(40 + i).padStart(2, "0")}:00Z`,
    }));
    t["messages"] = [...history, ...t["messages"]!];
    run.mockResolvedValue(result("reply"));
    await autoReply(fakeDb(t), input());
    const recentMessages = run.mock.calls[0]?.[1]?.recentMessages;
    expect(recentMessages).toHaveLength(10);
    expect(recentMessages[0]).toMatchObject({ body: "رسالة 3", direction: "inbound" });
    expect(recentMessages[9]).toMatchObject({ body: "رسالة 12", direction: "outbound" });
    expect(recentMessages.some((m: Row) => m["body"] === "بكام التيشيرت؟")).toBe(false);
  });
  it("never answers a conversation a staff member holds", async () => {
    expect((await autoReply(fakeDb(base("active", "needs_human")), input())).status).toBe(
      "skipped",
    );
    expect(run).not.toHaveBeenCalled();
  });
  it("drops the reply when a staff reply arrived while the AI was thinking", async () => {
    const t = base("active");
    run.mockImplementation(async () => {
      t["messages"]!.push({
        id: "m2",
        conversation_id: "c1",
        direction: "outbound",
        created_at: "2026-11-30T10:00:05Z",
      });
      return result("reply");
    });
    expect((await autoReply(fakeDb(t), input())).status).toBe("not_sent");
    expect(deliver).not.toHaveBeenCalled();
  });
  it("drops the reply when the owner switched it off meanwhile", async () => {
    const t = base("active");
    run.mockImplementation(async () => {
      t["architecture_versions"]![0]!["status"] = "draft";
      return result("reply");
    });
    expect((await autoReply(fakeDb(t), input())).status).toBe("not_sent");
    expect(deliver).not.toHaveBeenCalled();
  });
  it("hands a complaint to the team after telling the customer", async () => {
    const t = base("active");
    run.mockResolvedValue(result("human"));
    await autoReply(fakeDb(t), input());
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["conversations"]![0]!["status"]).toBe("needs_human");
  });
  it("claims the inbound event atomically when the same message is processed concurrently", async () => {
    const t = base("active");
    run.mockResolvedValue(result("reply"));
    const db = fakeDb(t);
    const statuses = await Promise.all([autoReply(db, input()), autoReply(db, input())]);
    expect(statuses.map((value) => value.status).sort()).toEqual(["duplicate", "sent"]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(t["manual_outbox"]).toHaveLength(1);
  });
  it("sends nothing when the run fails", async () => {
    const t = base("active");
    run.mockRejectedValue(new Error("رصيد غير كافٍ"));
    expect((await autoReply(fakeDb(t), input())).status).toBe("failed");
    expect(deliver).not.toHaveBeenCalled();
    expect(t["architecture_action_executions"]![0]!["status"]).toBe("failed");
  });
});

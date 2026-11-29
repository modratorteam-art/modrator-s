import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./meta.server", () => ({
  pageTokenForScope: vi.fn(
    async (_db: unknown, ws: string, _sys: string, channel = "messenger") => ({
      conn: { id: `conn-${ws}-${channel}`, external_id: channel === "whatsapp" ? "PHONE1" : "P1" },
      token: "tok",
    }),
  ),
  graphVersionCached: vi.fn(async () => "v21.0"),
}));

import { attemptDelivery, messengerHandoverAlert } from "./channels.server";

type Row = Record<string, unknown>;
/** Minimal stateful fake of the query builder used by delivery code. */
function database(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = {
    delivery_attempts: [],
    audit_logs: [],
    messages: [],
    ...structuredClone(seed),
  };
  let n = 0;
  const from = (name: string) => {
    tables[name] ??= [];
    const filters: ((r: Row) => boolean)[] = [];
    let mutation: Row | undefined,
      inserted: Row | undefined,
      end = Infinity;
    const q: any = {
      select: () => q,
      order: () => q,
      eq: (k: string, v: unknown) => {
        filters.push((r) => r[k] === v);
        return q;
      },
      in: (k: string, v: unknown[]) => {
        filters.push((r) => v.includes(r[k]));
        return q;
      },
      lte: (k: string, v: string) => {
        filters.push((r) => String(r[k]) <= v);
        return q;
      },
      gte: (k: string, v: string) => {
        filters.push((r) => String(r[k]) >= v);
        return q;
      },
      limit: (x: number) => {
        end = x;
        return q;
      },
      insert: (row: Row) => {
        inserted = { id: `row${n++}`, ...row };
        tables[name]!.push(inserted);
        return q;
      },
      update: (row: Row) => {
        mutation = row;
        return q;
      },
      single: () => Promise.resolve(run(true)),
      maybeSingle: () => Promise.resolve(run(true)),
      then: (res: (r: unknown) => void, rej?: (e: unknown) => void) =>
        Promise.resolve(run(false)).then(res, rej),
    };
    const run = (single: boolean) => {
      let rows = inserted ? [inserted] : tables[name]!.filter((r) => filters.every((f) => f(r)));
      rows = rows.slice(0, end);
      if (mutation)
        rows.forEach((r) => Object.assign(r, mutation, { updated_at: new Date().toISOString() }));
      return { data: single ? (rows[0] ?? null) : rows, error: null };
    };
    return q;
  };
  return { db: { from } as never, tables };
}

const LOCK_BODY =
  '{"error":{"message":"(#10) Message failed to send because another app is controlling this thread.","type":"OAuthException","code":10,"error_subcode":2018300,"fbtrace_id":"A1"}}';
function seed(channel: "messenger" | "whatsapp") {
  return {
    outbound_deliveries: [
      {
        id: "del1",
        workspace_id: "wA",
        system: "services",
        conversation_id: "c1",
        reply_draft_id: "d1",
        channel,
        status: "pending",
        attempts: 0,
        max_attempts: 4,
        next_attempt_at: "2000-01-01T00:00:00Z",
        idempotency_key: "draft:d1",
        external_message_id: null,
        last_error: null,
      },
    ],
    reply_drafts: [
      {
        id: "d1",
        workspace_id: "wA",
        system: "services",
        node_id: "engine2:run1",
        sources: { engine: "engine2", run_id: "run1", revision: "rev1" },
        origin: "engine",
        status: "approved",
        body: "أهلًا بك",
        attachments: [],
        conversation_id: "c1",
        conversations: { auto_reply_paused: false, customer_id: "cu1" },
      },
    ],
    customer_channels: [
      { customer_id: "cu1", channel, handle: channel === "whatsapp" ? "201000000000" : "PSID1" },
    ],
    messages: [
      { conversation_id: "c1", direction: "inbound", created_at: new Date().toISOString() },
    ],
    channel_connections: [{ workspace_id: "wA", system: "services", channel, last_error: null }],
    // The delivery gate only sends drafts written by the currently selected engine revision.
    system_settings: [
      { workspace_id: "wA", system: "services", active_reply_engine: "engine2", reply_engine_revision: "rev1" },
    ],
  };
}
const respond = (status: number, body: string) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );
afterEach(() => vi.unstubAllGlobals());

describe("Messenger delivery on a handover conflict", () => {
  it("preserves the original error, marks failed (not sent), persists the classification", async () => {
    respond(400, LOCK_BODY);
    const { db, tables } = database(seed("messenger"));
    const r = await attemptDelivery(db, "del1");
    expect(r).toMatchObject({ status: "failed", errorClass: "messenger_handover_conflict" });
    const del = tables["outbound_deliveries"]![0]!;
    expect(del["status"]).toBe("failed");
    expect(del["external_message_id"]).toBeNull();
    expect(String(del["last_error"])).toContain("2018300");
    expect(String(tables["delivery_attempts"]![0]!["error"])).toContain(
      "another app is controlling this thread",
    );
    expect(tables["delivery_attempts"]![0]).toMatchObject({
      outcome: "failed_permanent",
      http_status: 400,
    });
    expect(tables["reply_drafts"]![0]!["status"]).toBe("send_failed");
    expect(tables["messages"]!.filter((m) => m["direction"] === "outbound")).toHaveLength(0);
    expect(tables["audit_logs"]![0]).toMatchObject({
      action: "delivery.failed",
      details: {
        error_class: "messenger_handover_conflict",
        user_message: "تعارض في التحكم بالمحادثة: يوجد تطبيق آخر يتحكم حاليًا في هذه المحادثة.",
      },
    });
  });
  it("is not retried: a second attempt makes no new call", async () => {
    respond(400, LOCK_BODY);
    const { db, tables } = database(seed("messenger"));
    await attemptDelivery(db, "del1");
    const calls = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    expect(await attemptDelivery(db, "del1")).toEqual({ status: "failed" });
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(calls);
    expect(tables["delivery_attempts"]).toHaveLength(1);
  });
  it("other Messenger failures keep existing behavior (no classification)", async () => {
    respond(
      400,
      '{"error":{"message":"(#27) The business must have conversation-control permission.","code":27,"error_subcode":1893034}}',
    );
    const a = database(seed("messenger"));
    expect(await attemptDelivery(a.db, "del1")).toEqual({
      status: "failed",
      error: expect.stringContaining("1893034"),
    });
    expect(a.tables["audit_logs"]![0]!["details"]).not.toHaveProperty("error_class");
    respond(429, "rate");
    const b = database(seed("messenger"));
    expect((await attemptDelivery(b.db, "del1")).status).toBe("retry");
  });
  it("WhatsApp delivery is unchanged even with the same error text", async () => {
    respond(400, LOCK_BODY);
    const { db, tables } = database(seed("whatsapp"));
    const r = await attemptDelivery(db, "del1");
    expect(r).toEqual({ status: "failed", error: expect.stringContaining("2018300") });
    expect(tables["audit_logs"]![0]!["details"]).not.toHaveProperty("error_class");
  });
});

describe("Handover alert is workspace-scoped", () => {
  const recent = new Date(Date.now() - 3600_000).toISOString();
  const lock = `HTTP 400: ${LOCK_BODY}`;
  const data = () =>
    database({
      channel_connections: [
        {
          workspace_id: "wA",
          system: "services",
          channel: "messenger",
          external_id: "PA",
          display_name: "صفحة أ",
          connected_at: "2026-01-01T00:00:00Z",
          last_outbound_at: null,
        },
        {
          workspace_id: "wB",
          system: "services",
          channel: "messenger",
          external_id: "PB",
          display_name: "صفحة ب",
          connected_at: "2026-01-01T00:00:00Z",
          last_outbound_at: null,
        },
        {
          workspace_id: "wC",
          system: "services",
          channel: "messenger",
          external_id: "PC",
          display_name: "صفحة ج",
          connected_at: "2026-01-01T00:00:00Z",
          last_outbound_at: recent,
        },
      ],
      outbound_deliveries: [
        {
          workspace_id: "wB",
          system: "services",
          channel: "messenger",
          status: "failed",
          last_error: lock,
          updated_at: recent,
        },
        {
          workspace_id: "wC",
          system: "services",
          channel: "messenger",
          status: "failed",
          last_error: lock,
          updated_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
        },
      ],
    });
  it("workspace A cannot see workspace B's conflict; B sees its own page", async () => {
    const { db } = data();
    expect(await messengerHandoverAlert(db, "wA", "services")).toMatchObject({
      pageId: "PA",
      pageName: "صفحة أ",
      active: false,
      count: 0,
    });
    expect(await messengerHandoverAlert(db, "wB", "services")).toMatchObject({
      pageId: "PB",
      pageName: "صفحة ب",
      active: true,
      count: 1,
    });
  });
  it("an old conflict followed by a successful send is not an active alert", async () => {
    const { db } = data();
    expect((await messengerHandoverAlert(db, "wC", "services"))?.active).toBe(false);
  });
  it("no Messenger connection → nothing to show", async () => {
    const { db } = data();
    expect(await messengerHandoverAlert(db, "wZ", "services")).toBeNull();
  });
});

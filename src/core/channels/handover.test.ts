import { describe, expect, it } from "vitest";
import { parseMessengerPayload } from "../channels";
import {
  handoverStatus,
  isMetaHandoverLockError,
  mergeSubscribedFields,
  parseMetaError,
  HANDOVER_ALERT_WINDOW_MS,
} from "./meta";

const msg = (mid: string, text = "مرحبا", extra: Record<string, unknown> = {}) => ({
  sender: { id: "U1" },
  recipient: { id: "P1" },
  timestamp: 1700000000000,
  message: { mid, text, ...extra },
});
const LOCK =
  'HTTP 400: {"error":{"message":"(#10) Message failed to send because another app is controlling this thread.","type":"OAuthException","code":10,"error_subcode":2018300,"fbtrace_id":"A1"}}';
const PERM =
  'HTTP 400: {"error":{"message":"(#27) The business must have conversation-control permission.","type":"OAuthException","code":27,"error_subcode":1893034}}';

describe("Messenger webhook parser: messaging + standby", () => {
  it("parses a standard entry.messaging event", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [{ id: "P1", messaging: [msg("m1")] }],
    });
    expect(r.messages).toEqual([
      {
        channel: "messenger",
        accountId: "P1",
        senderId: "U1",
        senderName: null,
        externalId: "m1",
        text: "مرحبا",
        timestamp: 1700000000000,
        source: "messaging",
      },
    ]);
  });
  it("parses an entry.standby event", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [{ id: "P1", standby: [msg("m2")] }],
    });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatchObject({
      externalId: "m2",
      accountId: "P1",
      senderId: "U1",
      source: "standby",
    });
  });
  it("both structures produce the same normalized shape (only source differs)", () => {
    const a = parseMessengerPayload({
      object: "page",
      entry: [
        {
          id: "P1",
          messaging: [
            msg("m3", "x", {
              attachments: [{ type: "image", payload: { url: "https://x/i.jpg" } }],
            }),
          ],
        },
      ],
    }).messages[0]!;
    const b = parseMessengerPayload({
      object: "page",
      entry: [
        {
          id: "P1",
          standby: [
            msg("m3", "x", {
              attachments: [{ type: "image", payload: { url: "https://x/i.jpg" } }],
            }),
          ],
        },
      ],
    }).messages[0]!;
    expect({ ...a, source: undefined }).toEqual({ ...b, source: undefined });
    expect(b.media).toEqual([{ kind: "image", url: "https://x/i.jpg", mime: null }]);
  });
  it("duplicate message ids are emitted once", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [
        { id: "P1", messaging: [msg("m4")], standby: [msg("m4")] },
        { id: "P1", standby: [msg("m4")] },
      ],
    });
    expect(r.messages).toHaveLength(1);
    expect(r.deliveryKey).toBe("m4");
  });
  it("different message ids with identical text are kept", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [{ id: "P1", messaging: [msg("m5", "نفس النص"), msg("m6", "نفس النص")] }],
    });
    expect(r.messages.map((m) => m.externalId)).toEqual(["m5", "m6"]);
  });
  it("page echoes are excluded in messaging and standby", () => {
    const echo = {
      sender: { id: "P1" },
      recipient: { id: "U1" },
      message: { mid: "e1", text: "رد الصفحة", is_echo: true },
    };
    const r = parseMessengerPayload({
      object: "page",
      entry: [
        {
          id: "P1",
          messaging: [echo],
          standby: [{ ...echo, message: { ...echo.message, mid: "e2" } }],
        },
      ],
    });
    expect(r.messages).toHaveLength(0);
  });
  it("delivery receipts, read receipts and postbacks are not customer messages", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [
        {
          id: "P1",
          messaging: [
            {
              sender: { id: "U1" },
              recipient: { id: "P1" },
              delivery: { mids: ["o1"], watermark: 5 },
            },
            { sender: { id: "U1" }, recipient: { id: "P1" }, read: { watermark: 6 } },
            {
              sender: { id: "U1" },
              recipient: { id: "P1" },
              postback: { title: "ابدأ", payload: "GET_STARTED" },
            },
          ],
          standby: [{ sender: { id: "U1" }, recipient: { id: "P1" }, read: { watermark: 7 } }],
        },
      ],
    });
    expect(r.messages).toHaveLength(0);
    expect(r.statuses).toEqual([
      { channel: "messenger", externalId: "o1", status: "delivered", error: null, timestamp: 5 },
    ]);
  });
  it("handles multiple entries in one payload", () => {
    const r = parseMessengerPayload({
      object: "page",
      entry: [
        { id: "P1", messaging: [msg("a1")] },
        { id: "P2", standby: [{ ...msg("a2"), recipient: { id: "P2" } }] },
      ],
    });
    expect(r.messages.map((m) => [m.accountId, m.externalId, m.source])).toEqual([
      ["P1", "a1", "messaging"],
      ["P2", "a2", "standby"],
    ]);
  });
});

describe("Meta handover error classification", () => {
  it("code 10 + subcode 2018300 is a handover conflict", () => {
    expect(isMetaHandoverLockError('{"error":{"code":10,"error_subcode":2018300}}')).toBe(true);
    expect(parseMetaError(LOCK)).toMatchObject({ code: 10, subcode: 2018300 });
  });
  it("the exact Meta error body (as stored) is classified correctly, also when truncated", () => {
    expect(isMetaHandoverLockError(LOCK)).toBe(true);
    expect(isMetaHandoverLockError(LOCK.slice(0, 120))).toBe(true);
  });
  it("subcode 1893034 is NOT a thread ownership conflict", () =>
    expect(isMetaHandoverLockError(PERM)).toBe(false));
  it("unrelated Meta errors are not handover conflicts", () => {
    expect(
      isMetaHandoverLockError(
        'HTTP 400: {"error":{"message":"Invalid OAuth access token","code":190}}',
      ),
    ).toBe(false);
    expect(isMetaHandoverLockError('HTTP 400: {"error":{"code":10,"error_subcode":2018278}}')).toBe(
      false,
    );
    expect(isMetaHandoverLockError("HTTP 500: upstream")).toBe(false);
  });
  it("empty and null bodies are safe", () => {
    expect(isMetaHandoverLockError(null)).toBe(false);
    expect(isMetaHandoverLockError(undefined)).toBe(false);
    expect(isMetaHandoverLockError("")).toBe(false);
    expect(parseMetaError(null)).toBeNull();
  });
});

describe("Page subscription fields", () => {
  it("adds standby while keeping fields already subscribed", () => {
    expect(mergeSubscribedFields(["messages", "message_reads"])).toEqual([
      "messages",
      "message_reads",
      "messaging_postbacks",
      "standby",
    ]);
    expect(mergeSubscribedFields(undefined)).toEqual([
      "messages",
      "messaging_postbacks",
      "standby",
    ]);
  });
});

describe("Handover alert visibility", () => {
  const now = Date.parse("2026-11-17T12:00:00Z");
  const conn = {
    external_id: "P1",
    display_name: "متجر النور",
    connected_at: "2026-11-01T00:00:00Z",
    last_outbound_at: "2026-11-16T00:00:00Z",
  };
  const fail = (at: string, error = LOCK, status = "failed") => ({
    status,
    last_error: error,
    updated_at: at,
  });
  it("recent unresolved conflict on the current page is active and names the page", () => {
    expect(handoverStatus(conn, [fail("2026-11-17T10:00:00Z")], now)).toEqual({
      pageId: "P1",
      pageName: "متجر النور",
      active: true,
      count: 1,
      lastAt: "2026-11-17T10:00:00Z",
    });
  });
  it("old, resolved (later successful send), resent, pre-connection or non-handover failures are not active", () => {
    expect(
      handoverStatus(
        conn,
        [fail(new Date(now - HANDOVER_ALERT_WINDOW_MS - 1000).toISOString())],
        now,
      )?.active,
    ).toBe(false);
    expect(handoverStatus(conn, [fail("2026-11-15T10:00:00Z")], now)?.active).toBe(false);
    expect(
      handoverStatus(
        { ...conn, last_outbound_at: null, connected_at: "2026-11-17T11:00:00Z" },
        [fail("2026-11-17T10:00:00Z")],
        now,
      )?.active,
    ).toBe(false);
    expect(
      handoverStatus(conn, [fail("2026-11-17T10:00:00Z", LOCK, "accepted")], now)?.active,
    ).toBe(false);
    expect(handoverStatus(conn, [fail("2026-11-17T10:00:00Z", PERM)], now)?.active).toBe(false);
  });
  it("no connected page → no status", () =>
    expect(
      handoverStatus({ ...conn, external_id: null }, [fail("2026-11-17T10:00:00Z")], now),
    ).toBeNull());
});

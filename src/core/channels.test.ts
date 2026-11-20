import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  backoffMs, classifyHttp, classifyThrown, deriveConnectionStatus, mergeStatus, nextDeliveryState,
  parseMessengerPayload, parseWhatsAppPayload, verifyMetaSignature, withinWhatsAppWindow,
} from "./channels";
import { paymentIdempotencyKey } from "./payments";

const id = (j: any) => j?.message_id ?? null;

describe("Webhook signature", () => {
  const body = '{"object":"page"}';
  const good = "sha256=" + createHmac("sha256", "s3cret").update(body).digest("hex");
  it("accepts valid signature", async () => expect(await verifyMetaSignature(body, good, "s3cret")).toBe(true));
  it("rejects wrong secret, tampered body, missing header", async () => {
    expect(await verifyMetaSignature(body, good, "other")).toBe(false);
    expect(await verifyMetaSignature(body + " ", good, "s3cret")).toBe(false);
    expect(await verifyMetaSignature(body, null, "s3cret")).toBe(false);
    expect(await verifyMetaSignature(body, "md5=abc", "s3cret")).toBe(false);
  });
});

describe("Send outcome classification", () => {
  it("2xx with id = accepted; 2xx without id = unknown (never success)", () => {
    expect(classifyHttp(200, '{"message_id":"m1"}', id)).toMatchObject({ kind: "accepted", externalId: "m1" });
    expect(classifyHttp(200, "", id).kind).toBe("unknown");
    expect(classifyHttp(200, "not json", id).kind).toBe("unknown");
  });
  it("429/503 retryable, 500 unknown, 400 permanent", () => {
    expect(classifyHttp(429, "", id).kind).toBe("failed_retryable");
    expect(classifyHttp(503, "", id).kind).toBe("failed_retryable");
    expect(classifyHttp(500, "", id).kind).toBe("unknown");
    expect(classifyHttp(400, "bad", id).kind).toBe("failed_permanent");
  });
  it("timeout/reset = unknown; connection refused = retryable", () => {
    expect(classifyThrown(new DOMException("signal timed out", "TimeoutError")).kind).toBe("unknown");
    expect(classifyThrown(new Error("ECONNRESET")).kind).toBe("unknown");
    expect(classifyThrown(new Error("ECONNREFUSED")).kind).toBe("failed_retryable");
  });
});

describe("Retry policy", () => {
  it("unknown is never auto-retried", () => expect(nextDeliveryState({ kind: "unknown", error: "", httpStatus: null }, 1)).toEqual({ state: "unknown", retryInMs: null }));
  it("retryable uses growing backoff and stops at the limit", () => {
    const r = { kind: "failed_retryable", error: "", httpStatus: 429 } as const;
    expect(nextDeliveryState(r, 1).state).toBe("retry");
    expect(backoffMs(2)).toBeGreaterThan(backoffMs(1));
    expect(nextDeliveryState(r, 4)).toEqual({ state: "exhausted", retryInMs: null });
  });
  it("status callbacks never regress", () => {
    expect(mergeStatus("read", "sent")).toBe("read");
    expect(mergeStatus("accepted", "delivered")).toBe("delivered");
    expect(mergeStatus("delivered", "failed")).toBe("delivered");
    expect(mergeStatus("accepted", "failed")).toBe("failed");
  });
});

describe("Connection status", () => {
  const base = { configured: true, externalId: "123", credentialOk: true, lastError: null, lastInboundAt: "x", lastOutboundAt: "y" };
  it("connected_tested only after verified credentials + real inbound + real outbound", () => {
    expect(deriveConnectionStatus(base)).toBe("connected_tested");
    expect(deriveConnectionStatus({ ...base, lastOutboundAt: null })).toBe("needs_setup");
    expect(deriveConnectionStatus({ ...base, credentialOk: null })).toBe("needs_setup");
  });
  it("not configured / disconnected / error states", () => {
    expect(deriveConnectionStatus({ ...base, configured: false })).toBe("not_configured");
    expect(deriveConnectionStatus({ ...base, externalId: null })).toBe("needs_setup");
    expect(deriveConnectionStatus({ ...base, credentialOk: false })).toBe("disconnected");
    expect(deriveConnectionStatus({ ...base, lastError: "x" })).toBe("error");
  });
});

describe("Payload parsing & dedupe keys", () => {
  it("Messenger: ignores echoes; same payload gives same delivery key", () => {
    const p = { object: "page", entry: [{ id: "P", messaging: [
      { sender: { id: "U" }, recipient: { id: "P" }, message: { mid: "m1", text: "hi" } },
      { sender: { id: "P" }, recipient: { id: "U" }, message: { mid: "m2", text: "echo", is_echo: true } },
    ] }] };
    const a = parseMessengerPayload(p), b = parseMessengerPayload(structuredClone(p));
    expect(a.messages).toHaveLength(1);
    expect(a.deliveryKey).toBe(b.deliveryKey);
    expect(parseMessengerPayload({ object: "user" }).messages).toHaveLength(0);
  });
  it("WhatsApp: messages + statuses with errors", () => {
    const r = parseWhatsAppPayload({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "9" }, messages: [{ from: "201", id: "w1", type: "text", text: { body: "x" } }], statuses: [{ id: "o1", status: "failed", errors: [{ code: 131047 }] }, { id: "o2", status: "weird" }] } }] }] });
    expect(r.messages[0]).toMatchObject({ accountId: "9", senderId: "201", externalId: "w1" });
    expect(r.statuses).toHaveLength(1);
    expect(r.statuses[0]!.error).toContain("131047");
  });
  it("WhatsApp 24h window", () => {
    const now = Date.now();
    expect(withinWhatsAppWindow(new Date(now - 3600_000).toISOString(), now)).toBe(true);
    expect(withinWhatsAppWindow(new Date(now - 25 * 3600_000).toISOString(), now)).toBe(false);
    expect(withinWhatsAppWindow(null, now)).toBe(false);
  });
});

describe("Payments", () => {
  it("idempotency key is stable per provider payment", () => expect(paymentIdempotencyKey({ provider: "x", providerPaymentId: "p1" })).toBe("payment:x:p1"));
});

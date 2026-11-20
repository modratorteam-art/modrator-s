// Unified channel layer: pure logic shared by every channel adapter (no I/O here).
// Each adapter keeps its own platform rules; this module only normalizes outcomes, retries and parsing.

export type ChannelKind = "messenger" | "whatsapp";

export type ConnectionStatus = "not_configured" | "needs_setup" | "disconnected" | "connected_tested" | "error";

/** Normalized result of one send attempt. */
export type SendOutcome =
  | { kind: "accepted"; externalId: string | null; httpStatus: number }
  | { kind: "failed_permanent"; error: string; httpStatus: number | null }
  | { kind: "failed_retryable"; error: string; httpStatus: number | null }
  /** Request may have reached the platform (timeout / dropped connection / unreadable 2xx). Never auto-resent. */
  | { kind: "unknown"; error: string; httpStatus: number | null }
  | { kind: "not_configured"; error: string };

export interface InboundMessage {
  channel: ChannelKind;
  /** Page id (Messenger) or phone_number_id (WhatsApp) that received the message. */
  accountId: string;
  /** Sender id: PSID (Messenger) or E.164 digits (WhatsApp). */
  senderId: string;
  senderName: string | null;
  externalId: string;
  text: string;
  timestamp: number | null;
  /** Images / voice notes attached by the customer (Messenger gives a URL). */
  media?: { kind: "image" | "audio"; url: string; mime: string | null }[];
  /** Messenger only: which webhook array carried the event ("standby" = another app controls the thread). */
  source?: MessengerEventSource;
}

export type MessengerEventSource = "messaging" | "standby";

export interface StatusUpdate {
  channel: ChannelKind;
  externalId: string;
  status: "sent" | "delivered" | "read" | "failed";
  error: string | null;
  timestamp: number | null;
}

export interface ChannelAdapter {
  kind: ChannelKind;
  configured(): boolean;
  send(recipientId: string, text: string, idempotencyKey: string): Promise<SendOutcome>;
  /** Send one image or voice note from a (temporary) public URL. */
  sendMedia(recipientId: string, kind: "image" | "audio", url: string): Promise<SendOutcome>;
}

export const MAX_SEND_ATTEMPTS = 4;
export const MAX_EVENT_ATTEMPTS = 5;

/** Exponential backoff with cap: 30s, 2m, 8m, 32m, 60m... */
export function backoffMs(attempt: number): number {
  return Math.min(30_000 * 4 ** Math.max(0, attempt - 1), 60 * 60_000);
}

/** Classify an HTTP response from a platform send API. */
export function classifyHttp(status: number, body: string, extractId: (json: any) => string | null): SendOutcome {
  if (status >= 200 && status < 300) {
    let json: any = null;
    try { json = JSON.parse(body); } catch { /* unreadable */ }
    const id = json ? extractId(json) : null;
    // 2xx without a message id: platform may or may not have delivered — treat as unknown, not success.
    if (!id) return { kind: "unknown", error: "استجابة ناجحة بدون معرّف رسالة", httpStatus: status };
    return { kind: "accepted", externalId: id, httpStatus: status };
  }
  const msg = `HTTP ${status}: ${body.slice(0, 300)}`;
  if (status === 429 || status === 408) return { kind: "failed_retryable", error: msg, httpStatus: status };
  // 5xx from the platform can mean the message was processed; do not resend blindly.
  if (status >= 500) return { kind: status === 503 ? "failed_retryable" : "unknown", error: msg, httpStatus: status };
  return { kind: "failed_permanent", error: msg, httpStatus: status };
}

/** Classify a thrown fetch error. Errors before the request left (DNS, refused) are safe to retry; timeouts are not. */
export function classifyThrown(e: unknown): SendOutcome {
  const m = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  if (/abort|timeout|timed out|socket hang up|ECONNRESET|reset/i.test(m)) return { kind: "unknown", error: m, httpStatus: null };
  if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|getaddrinfo|network/i.test(m)) return { kind: "failed_retryable", error: m, httpStatus: null };
  return { kind: "unknown", error: m, httpStatus: null };
}

export type DeliveryState = "pending" | "sending" | "retry" | "accepted" | "sent" | "delivered" | "read" | "failed" | "unknown" | "exhausted";

/** Next delivery state after an attempt. */
export function nextDeliveryState(o: SendOutcome, attempt: number, max = MAX_SEND_ATTEMPTS): { state: DeliveryState; retryInMs: number | null } {
  switch (o.kind) {
    case "accepted": return { state: "accepted", retryInMs: null };
    case "unknown": return { state: "unknown", retryInMs: null };
    case "failed_permanent": return { state: "failed", retryInMs: null };
    case "not_configured": return { state: "failed", retryInMs: null };
    case "failed_retryable": return attempt >= max ? { state: "exhausted", retryInMs: null } : { state: "retry", retryInMs: backoffMs(attempt) };
  }
}

const RANK: Record<string, number> = { accepted: 1, sent: 2, delivered: 3, read: 4 };
/** Apply a platform status callback without regressing (an old "sent" never overwrites "read"). */
export function mergeStatus(current: DeliveryState, incoming: StatusUpdate["status"]): DeliveryState {
  if (incoming === "failed") return current === "delivered" || current === "read" ? current : "failed";
  const c = RANK[current] ?? 0;
  return (RANK[incoming] ?? 0) > c ? incoming : current;
}

/** Derive the displayed connection status. "connected_tested" only after a verified inbound AND an accepted outbound. */
export function deriveConnectionStatus(c: {
  configured: boolean; externalId: string | null; credentialOk: boolean | null; lastError: string | null;
  lastInboundAt: string | null; lastOutboundAt: string | null;
}): ConnectionStatus {
  if (!c.configured) return "not_configured";
  if (!c.externalId) return "needs_setup";
  if (c.credentialOk === false) return "disconnected";
  if (c.lastError) return "error";
  if (c.credentialOk && c.lastInboundAt && c.lastOutboundAt) return "connected_tested";
  return "needs_setup";
}

export const CONNECTION_LABEL: Record<ConnectionStatus, string> = {
  not_configured: "غير مُعدّة",
  needs_setup: "تحتاج إلى استكمال الإعداد",
  disconnected: "غير متصلة",
  connected_tested: "متصلة وتم اختبارها",
  error: "يوجد خطأ يحتاج إلى معالجة",
};

// ---------- Signature verification (Meta X-Hub-Signature-256) ----------
function hex(buf: ArrayBuffer) { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
export async function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  return safeEqual(header.slice(7), hex(sig));
}

// ---------- Payload parsing ----------
/**
 * Messenger events arrive in `entry.messaging` (we control the thread) or `entry.standby` (another app does).
 * Both normalize into the same InboundMessage / StatusUpdate shapes and enter the same ingestion pipeline.
 * Echoes, read receipts and postbacks are never customer messages; one mid is emitted once per payload.
 */
export function parseMessengerPayload(p: any): { messages: InboundMessage[]; statuses: StatusUpdate[]; deliveryKey: string } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  const keys: string[] = [];
  const seen = new Set<string>();
  if (p?.object !== "page" || !Array.isArray(p.entry)) return { messages, statuses, deliveryKey: "" };
  for (const e of p.entry) {
    const groups: [MessengerEventSource, unknown][] = [["messaging", e?.messaging], ["standby", e?.standby]];
    for (const [source, list] of groups) for (const m of Array.isArray(list) ? (list as any[]) : []) {
      const page = String(m?.recipient?.id ?? e.id ?? "");
      if (m?.message && !m.message.is_echo && m.message.mid) {
        const mid = String(m.message.mid);
        if (seen.has(mid)) continue;
        seen.add(mid);
        keys.push(mid);
        const media = (Array.isArray(m.message.attachments) ? m.message.attachments : [])
          .filter((a: any) => (a?.type === "image" || a?.type === "audio") && typeof a?.payload?.url === "string")
          .map((a: any) => ({ kind: a.type as "image" | "audio", url: String(a.payload.url), mime: null }));
        messages.push({ channel: "messenger", accountId: page, senderId: String(m.sender?.id ?? ""), senderName: null, externalId: mid, text: String(m.message.text ?? (media.length ? "" : "[مرفق غير نصي]")), timestamp: m.timestamp ?? null, source, ...(media.length ? { media } : {}) });
      }
      if (m?.delivery?.mids) for (const mid of m.delivery.mids) {
        const k = `d:${mid}`;
        if (seen.has(k)) continue;
        seen.add(k);
        keys.push(k);
        statuses.push({ channel: "messenger", externalId: mid, status: "delivered", error: null, timestamp: m.delivery.watermark ?? null });
      }
    }
  }
  return { messages, statuses, deliveryKey: keys.join("|") };
}

export function parseWhatsAppPayload(p: any): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const e of p?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value ?? {};
    const acct = String(v?.metadata?.phone_number_id ?? "");
    const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [String(c.wa_id), c?.profile?.name ?? null]));
    for (const m of v.messages ?? []) {
      messages.push({ channel: "whatsapp", accountId: acct, senderId: String(m.from), senderName: names.get(String(m.from)) ?? null, externalId: String(m.id), text: m.type === "text" ? String(m.text?.body ?? "") : `[${m.type}]`, timestamp: m.timestamp ? Number(m.timestamp) * 1000 : null });
    }
    for (const s of v.statuses ?? []) {
      if (!["sent", "delivered", "read", "failed"].includes(s.status)) continue;
      statuses.push({ channel: "whatsapp", externalId: String(s.id), status: s.status, error: s.errors?.length ? JSON.stringify(s.errors).slice(0, 500) : null, timestamp: s.timestamp ? Number(s.timestamp) * 1000 : null });
    }
  }
  return { messages, statuses };
}

/** WhatsApp free-form replies are only allowed within 24h of the customer's last message. */
export function withinWhatsAppWindow(lastInboundAt: string | null, now = Date.now()): boolean {
  return !!lastInboundAt && now - new Date(lastInboundAt).getTime() < 24 * 3600_000;
}

// Pure rules for the Dafter outbox monitor and inbound audit log (no I/O).
export const AUDIT_LIMIT = 50;
export const OUTBOX_FIELDS = "id,order_id,event_type,status,attempts,next_attempt_at,last_error,response_status,created_at,sent_at";
export const INBOUND_FIELDS = "id,order_id,event_type,status,dafter_status,collected_amount,occurred_at,received_at,payload_hash,event_id,idempotency_key";
const QUARANTINE_MS = 7 * 24 * 3600 * 1000;

export type OutboxRow = { status: string; next_attempt_at: string | null; last_error: string | null };
export type OutboxHealth = "sent" | "pending" | "processing" | "retrying" | "quarantined";

/** A failed event parked far in the future (or marked Quarantined) waits for a manual retry. */
export function outboxHealth(e: OutboxRow, now = Date.now()): OutboxHealth {
  if (e.status === "sent") return "sent";
  if (e.status === "processing") return "processing";
  if (e.status === "pending") return "pending";
  const next = e.next_attempt_at ? Date.parse(e.next_attempt_at) : NaN;
  if ((e.last_error ?? "").startsWith("Quarantined") || (Number.isFinite(next) && next - now > QUARANTINE_MS)) return "quarantined";
  return "retrying";
}

export const canRetry = (e: OutboxRow, now = Date.now()) => {
  const h = outboxHealth(e, now);
  return h === "quarantined" || h === "retrying";
};

/** Patch that returns a failed event to the send queue. */
export const retryPatch = (now: Date) => ({ status: "pending", next_attempt_at: now.toISOString(), locked_until: null, attempts: 0 });

export type InboundOutcome = "applied" | "stale" | "rejected" | "recorded";
export function inboundOutcome(status: string | null): InboundOutcome {
  if (status === "applied" || status === "accepted" || status === "processed") return "applied";
  if (status === "stale" || status === "stale_event") return "stale";
  if (status === "rejected" || status === "failed") return "rejected";
  return "recorded";
}

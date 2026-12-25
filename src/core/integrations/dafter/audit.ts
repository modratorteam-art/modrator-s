// Pure rules for the Dafter outbox monitor and inbound audit log (no I/O).
export const AUDIT_LIMIT = 50;
export const OUTBOX_FIELDS = "id,order_id,event_type,status,attempts,next_attempt_at,last_error,response_status,created_at,updated_at,sent_at";
export const INBOUND_FIELDS = "id,order_id,event_type,status,dafter_status,collected_amount,occurred_at,received_at,payload_hash,event_id,idempotency_key";
const QUARANTINE_MS = 7 * 24 * 3600 * 1000;

export type OutboxRow = { status: string; next_attempt_at: string | null; last_error: string | null; created_at?: string; updated_at?: string | null };
export type OutboxHealth = "sent" | "pending" | "processing" | "retrying" | "quarantined";

/** A failed event parked far in the future (or marked Quarantined) waits for a manual retry. */
export function outboxHealth(e: OutboxRow, now = Date.now()): OutboxHealth {
  if (e.status === "sent") return "sent";
  if (e.status === "processing") return "processing";
  if (e.status === "pending") return "pending";
  if (e.status === "dead_letter") return "quarantined";
  const next = e.next_attempt_at ? Date.parse(e.next_attempt_at) : NaN;
  if ((e.last_error ?? "").startsWith("Quarantined") || (Number.isFinite(next) && next - now > QUARANTINE_MS)) return "quarantined";
  return "retrying";
}

export const canRetry = (e: OutboxRow, now = Date.now()) => {
  const h = outboxHealth(e, now);
  return e.status === "dead_letter" || h === "quarantined" || h === "retrying";
};

const STALE_MS = 2 * 60 * 1000;
export function outboxAlertSummary(
  rows: (OutboxRow & { created_at: string; updated_at?: string | null })[],
  now = Date.now(),
) {
  const failedCount = rows.filter((r) => r.status === "failed").length;
  const deadLetterCount = rows.filter((r) => r.status === "dead_letter" || outboxHealth(r, now) === "quarantined").length;
  const stalePendingCount = rows.filter((r) => r.status === "pending" && now - Date.parse(r.created_at) > STALE_MS).length;
  const stuckProcessingCount = rows.filter((r) => r.status === "processing" && now - Date.parse(r.updated_at ?? r.created_at) > STALE_MS).length;
  const totalAffected = rows.filter((r) =>
    r.status === "failed" || r.status === "dead_letter" || outboxHealth(r, now) === "quarantined"
    || (r.status === "pending" && now - Date.parse(r.created_at) > STALE_MS)
    || (r.status === "processing" && now - Date.parse(r.updated_at ?? r.created_at) > STALE_MS),
  ).length;
  return { showAlert: totalAffected > 0, failedCount, deadLetterCount, stalePendingCount, stuckProcessingCount, totalAffected };
}

/** Patch that returns a failed event to the send queue. */
export const retryPatch = (now: Date) => ({ status: "pending", next_attempt_at: now.toISOString(), locked_until: null, attempts: 0 });

export type InboundOutcome = "applied" | "stale" | "rejected" | "recorded";
export function inboundOutcome(status: string | null): InboundOutcome {
  if (status === "applied" || status === "accepted" || status === "processed") return "applied";
  if (status === "stale" || status === "stale_event") return "stale";
  if (status === "rejected" || status === "failed") return "rejected";
  return "recorded";
}

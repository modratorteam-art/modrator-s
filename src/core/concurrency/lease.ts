// Per-conversation lease (pure parts). The lock itself lives in the database (conversation_leases + RPCs);
// these helpers decide how long to wait and when to renew, so they can be tested without a database.
export const LEASE_TTL_SECONDS = 90;
export const LEASE_MAX_WAIT_MS = 20_000;
export const LEASE_RENEW_EVERY_MS = 30_000;

export class LeaseBusyError extends Error {
  constructor(public readonly conversationId: string, public readonly waitedMs: number) {
    super(`المحادثة قيد المعالجة من عامل آخر (انتظار ${waitedMs}ms) — ستُعاد المحاولة`);
    this.name = "LeaseBusyError";
  }
}

/** Backoff delays between acquire attempts: 250ms doubling to 1s, never exceeding maxWaitMs in total. */
export function leaseWaitDelays(maxWaitMs = LEASE_MAX_WAIT_MS): number[] {
  const out: number[] = [];
  let total = 0, d = 250;
  while (total + d <= maxWaitMs) { out.push(d); total += d; d = Math.min(d * 2, 1000); }
  return out;
}

/** Renew well before expiry (a third of the TTL), bounded by the configured cadence. */
export function renewIntervalMs(ttlSeconds = LEASE_TTL_SECONDS): number {
  return Math.max(1000, Math.min(LEASE_RENEW_EVERY_MS, Math.floor((ttlSeconds * 1000) / 3)));
}

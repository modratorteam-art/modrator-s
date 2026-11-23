// Background approval claim: a held draft being approved is marked in its own hold_reason so it leaves every
// list immediately and a second approval (another tab, a refresh) cannot run the pipeline twice.
// A claim older than CLAIM_TTL_MS is treated as abandoned (the background run died) and the card shows again.
export const CLAIM_PREFIX = "learning:processing:";
export const CLAIM_TTL_MS = 5 * 60 * 1000;

/** Marker stored in hold_reason: prefix + ISO time + "|" + the original reason (restored afterwards). */
export function claimMarker(original: string | null, now: Date): string {
  return `${CLAIM_PREFIX}${now.toISOString()}|${original ?? ""}`;
}

/** True while a background approval owns this draft. */
export function isActiveClaim(holdReason: string | null | undefined, now: Date): boolean {
  if (!holdReason?.startsWith(CLAIM_PREFIX)) return false;
  const at = Date.parse(holdReason.slice(CLAIM_PREFIX.length).split("|")[0] ?? "");
  return Number.isFinite(at) && now.getTime() - at < CLAIM_TTL_MS;
}

/** The human-readable reason behind a (possibly stale) claim marker; null when there was none. */
export function originalHoldReason(holdReason: string | null | undefined): string | null {
  if (!holdReason) return null;
  if (!holdReason.startsWith(CLAIM_PREFIX)) return holdReason;
  const i = holdReason.indexOf("|");
  const rest = i >= 0 ? holdReason.slice(i + 1) : "";
  return rest || null;
}

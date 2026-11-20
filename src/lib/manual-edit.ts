// Pure rules for manual order/booking edits (tested in manual-edit.test.ts).

/** Status changed by hand is stamped as manual so status replies show where it came from. */
export function manualStatusPatch<S extends string>(prev: S, next: S, now: Date = new Date()): { status: S; status_source?: string; status_updated_at?: string } {
  if (prev === next) return { status: next };
  return { status: next, status_source: "manual", status_updated_at: now.toISOString() };
}

/** Parses a typed money amount; empty means "no total", anything invalid or negative is rejected. */
export function parseAmount(raw: string): number | null | "invalid" {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : "invalid";
}

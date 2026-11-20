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

/** Parses a typed line quantity: whole number ≥ 1, else invalid. */
export function parseQuantity(raw: string): number | "invalid" {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n >= 1 ? n : "invalid";
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Recomputes an edited order's money: subtotal = Σ quantity × unit price, total = subtotal + shipping.
 * Returns null when there are no lines or any line has no price — then the total stays a manual field.
 */
export function orderTotals(lines: { quantity: number; unit_price: number | null }[], shipping: number | null): { subtotal: number; total: number } | null {
  if (!lines.length || lines.some((l) => l.unit_price == null)) return null;
  const subtotal = round2(lines.reduce((s, l) => s + l.quantity * (l.unit_price as number), 0));
  return { subtotal, total: round2(subtotal + (shipping ?? 0)) };
}

// Quick consecutive customer messages (pure). When a customer sends several short messages in a row, only the
// newest one is processed (debounce) and the reply must cover all of them. Original messages are never edited.
export const BURST_GAP_MS = 90_000;
export const BURST_MAX = 5;
const MAX_CHARS = 4000;

export interface BurstMessage { id: string; direction: string; body: string; created_at: string }

/**
 * Earlier inbound messages that belong to the same unanswered burst as transcript[currentIndex]:
 * consecutive inbound messages right before it, each within `gapMs` of the next, with no reply of ours
 * anywhere after them (a reply sent later means they were already answered).
 */
export function earlierBurst(transcript: readonly BurstMessage[], currentIndex: number, gapMs = BURST_GAP_MS, max = BURST_MAX): BurstMessage[] {
  const cur = transcript[currentIndex];
  if (!cur || cur.direction !== "inbound") return [];
  if (transcript.some((m, i) => i > currentIndex && m.direction === "outbound")) return [];
  const out: BurstMessage[] = [];
  let next = cur;
  for (let i = currentIndex - 1; i >= 0 && out.length < max; i--) {
    const m = transcript[i]!;
    if (m.direction === "note") continue;
    if (m.direction !== "inbound") break;
    if (new Date(next.created_at).getTime() - new Date(m.created_at).getTime() > gapMs) break;
    out.unshift(m);
    next = m;
  }
  return out.filter((m) => m.body.trim());
}

/** Text the engine answers: earlier burst messages (oldest first) then the current one, one per line. */
export function burstText(earlier: readonly BurstMessage[], current: string): string {
  if (!earlier.length) return current;
  return [...earlier.map((m) => m.body.trim()), current.trim()].filter(Boolean).join("\n").slice(-MAX_CHARS);
}

/** Debounce wait still owed for a message that arrived at `createdAt` (0 when the window already passed). */
export function debounceRemainingMs(createdAt: string | null, windowMs: number, now = Date.now()): number {
  if (!createdAt || windowMs <= 0) return 0;
  return Math.max(0, Math.min(windowMs, new Date(createdAt).getTime() + windowMs - now));
}

export const DEBOUNCE_SKIP_REASON = "تجميع رسائل متتالية: وصلت رسالة أحدث خلال نافذة الانتظار — سيُرد على الرسائل معًا";

// Stale-reply guard (pure): an automatic reply belongs to one customer message; once a newer inbound exists,
// that reply was written on outdated context and must not be sent.
export const SUPERSEDED_REASON = "وصلت رسالة أحدث من العميل قبل الإرسال — سيُرد عليها بالسياق الكامل";

export function isSuperseded(ownCreatedAt: string | null, ownId: string, latestInbound: { id: string; created_at: string } | null): boolean {
  if (!ownCreatedAt || !latestInbound || latestInbound.id === ownId) return false;
  return new Date(latestInbound.created_at).getTime() > new Date(ownCreatedAt).getTime();
}

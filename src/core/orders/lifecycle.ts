export const ACTIVE_ORDER_STATUSES = ['pending', 'review', 'confirmed', 'deferred', 'shipped', 'redispatch'] as const;
export const CLOSED_ORDER_STATUSES = ['delivered', 'returned', 'cancelled', 'partially_returned', 'partially_delivered'] as const;
export const ALL_ORDER_STATUSES = ['pending', 'review', 'confirmed', 'deferred', 'shipped', ...CLOSED_ORDER_STATUSES] as const;
export function orderLifecycle(status: string): 'active' | 'closed' | null {
  if (ACTIVE_ORDER_STATUSES.some(s => s === status)) return 'active';
  if (CLOSED_ORDER_STATUSES.some(s => s === status)) return 'closed';
  return null;
}
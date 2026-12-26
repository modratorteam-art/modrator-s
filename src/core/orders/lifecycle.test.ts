import { describe, it, expect } from 'vitest';
import { orderLifecycle } from './lifecycle';
describe('order lifecycle independently of AI visibility', () => {
  it.each(['pending','review','confirmed','deferred','shipped','redispatch'])('%s is active', status => expect(orderLifecycle(status)).toBe('active'));
  it.each(['returned','delivered','cancelled','partially_returned','partially_delivered'])('%s is closed', status => expect(orderLifecycle(status)).toBe('closed'));
  it('does not invent a lifecycle for an unknown status', () => expect(orderLifecycle('invalid')).toBeNull());
});
import { expect, it, vi } from 'vitest';
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
import { getStorePolicies, saveShippingRegion } from './store-policies.functions';
// The server-function mock exposes handlers, while production exports retain their callable type.
const handler = (fn: unknown) => fn as (v: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<unknown>;
it('refuses shipping regions reads outside workspace membership', async () => {
  const from = vi.fn();
  await expect(handler(getStorePolicies)({ data: { workspaceId: 'other-workspace' }, context: { userId: 'user', supabase: { rpc: async () => ({ data: false }), from } } })).rejects.toThrow('لا تملك صلاحية');
  expect(from).not.toHaveBeenCalled();
});
it('refuses shipping region writes without owner/admin role', async () => {
  const from = vi.fn(); const rpc = vi.fn(async () => ({ data: false }));
  await expect(handler(saveShippingRegion)({ data: { workspaceId: 'ws', region: { name: 'القاهرة', price: 60 } }, context: { userId: 'member', supabase: { rpc, from } } })).rejects.toThrow('للمالك والمدير');
  expect(rpc).toHaveBeenCalledWith('has_workspace_role', { _ws: 'ws', _user: 'member', _roles: ['owner', 'admin'] });
  expect(from).not.toHaveBeenCalled();
});

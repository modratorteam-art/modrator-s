import { expect, it, vi } from 'vitest';
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
import { getStorePolicies, saveStorePolicies, saveResponseTone } from './store-policies.functions';
import { EMPTY_POLICIES } from '@/core/runtime/store-policies';
// The server-function mock exposes handlers, while production exports retain their callable type.
const handler = (fn: unknown) => fn as (v: { data: Record<string, unknown>; context: { supabase: unknown; userId: string } }) => Promise<unknown>;
it('refuses policies reads outside workspace membership', async () => {
  const from = vi.fn();
  await expect(handler(getStorePolicies)({ data: { workspaceId: 'other-workspace' }, context: { userId: 'user', supabase: { rpc: async () => ({ data: false }), from } } })).rejects.toThrow('لا تملك صلاحية');
  expect(from).not.toHaveBeenCalled();
});
it('refuses saves without owner/admin role', async () => {
  const from = vi.fn(); const rpc = vi.fn(async () => ({ data: false }));
  await expect(handler(saveResponseTone)({ data: { workspaceId: 'ws', tone: 'فصحى' }, context: { userId: 'member', supabase: { rpc, from } } })).rejects.toThrow('للمالك والمدير');
  expect(rpc).toHaveBeenCalledWith('has_workspace_role', { _ws: 'ws', _user: 'member', _roles: ['owner', 'admin'] });
  expect(from).not.toHaveBeenCalled();
});
it('saves policies and tone independently so neither overwrites the other', async () => {
  const upsert = vi.fn(async () => ({ error: null }));
  const scope = { workspace_id: 'ws', system: 'ecommerce' };
  const db = { rpc: async () => ({ data: true }), from: (table: string) => table === 'workspaces' ? { select: () => ({ eq: () => ({ single: async () => ({ data: { system: 'ecommerce' } }) }) }) } : { upsert } };
  const context = { userId: 'owner', supabase: db };
  await handler(saveResponseTone)({ data: { workspaceId: 'ws', tone: 'فصحى' }, context });
  expect(upsert).toHaveBeenLastCalledWith({ ...scope, tone: 'فصحى' }, { onConflict: 'workspace_id' });
  await handler(saveStorePolicies)({ data: { workspaceId: 'ws', policies: { ...EMPTY_POLICIES, shipping: 'الشحن متاح' } }, context });
  expect(upsert).toHaveBeenLastCalledWith({ ...scope, ...EMPTY_POLICIES, shipping: 'الشحن متاح' }, { onConflict: 'workspace_id' });
});

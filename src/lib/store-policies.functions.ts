import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { EMPTY_POLICIES, policyInput, regionInput } from '@/core/runtime/store-policies';

const wsInput = z.object({ workspaceId: z.string().uuid() });
export const getStorePolicies = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(wsInput).handler(async ({ data, context }) => {
  const member = await context.supabase.rpc('is_workspace_member', { _ws: data.workspaceId, _user: context.userId });
  if (member.error || !member.data) throw new Error('لا تملك صلاحية الوصول لهذا الحساب');
  const [p, r] = await Promise.all([
    context.supabase.from('store_policies').select('*').eq('workspace_id', data.workspaceId).maybeSingle(),
    context.supabase.from('shipping_regions').select('id,name,price').eq('workspace_id', data.workspaceId).order('name').limit(1000),
  ]);
  if (p.error || r.error) throw new Error(p.error?.message ?? r.error?.message);
  return { policies: p.data ?? { ...EMPTY_POLICIES, tone: '' }, regions: r.data ?? [] };
});
async function writeScope(db: any, workspaceId: string, userId: string) {
  const role = await db.rpc('has_workspace_role', { _ws: workspaceId, _user: userId, _roles: ['owner', 'admin'] });
  if (role.error || !role.data) throw new Error('الحفظ متاح للمالك والمدير فقط');
  const ws = await db.from('workspaces').select('system').eq('id', workspaceId).single();
  if (ws.error || !ws.data) throw new Error('تعذر الوصول للحساب');
  return { workspace_id: workspaceId, system: ws.data.system };
}
export const saveStorePolicies = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(wsInput.extend({ policies: policyInput })).handler(async ({ data, context }) => {
  const scope = await writeScope(context.supabase, data.workspaceId, context.userId);
  const r = await context.supabase.from('store_policies').upsert({ ...scope, ...data.policies }, { onConflict: 'workspace_id' });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
export const saveResponseTone = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(wsInput.extend({ tone: z.string().max(6000) })).handler(async ({ data, context }) => {
  const scope = await writeScope(context.supabase, data.workspaceId, context.userId);
  const r = await context.supabase.from('store_policies').upsert({ ...scope, tone: data.tone }, { onConflict: 'workspace_id' });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
export const saveShippingRegion = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(wsInput.extend({ id: z.string().uuid().optional(), region: regionInput })).handler(async ({ data, context }) => {
  const scope = await writeScope(context.supabase, data.workspaceId, context.userId);
  const r = data.id
    ? await context.supabase.from('shipping_regions').update(data.region).eq('id', data.id).eq('workspace_id', data.workspaceId).select('id').single()
    : await context.supabase.from('shipping_regions').insert({ ...scope, ...data.region }).select('id').single();
  if (r.error) throw new Error(r.error.code === '23505' ? 'هذه المنطقة مسجلة بالفعل' : r.error.message);
  return r.data;
});
export const deleteShippingRegion = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator(wsInput.extend({ id: z.string().uuid() })).handler(async ({ data, context }) => {
  await writeScope(context.supabase, data.workspaceId, context.userId);
  const r = await context.supabase.from('shipping_regions').delete().eq('workspace_id', data.workspaceId).eq('id', data.id).select('id').single();
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});

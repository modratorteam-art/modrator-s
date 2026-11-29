import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
const schema = z.object({ workspaceId: z.string().uuid(), system: z.enum(['ecommerce', 'services']) });
export const getReplyEngineSelection = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => schema.parse(d)).handler(async ({ data, context }) => {
  const result = await context.supabase.from('system_settings').select('active_reply_engine,reply_engine_revision,auto_reply_enabled').eq('workspace_id', data.workspaceId).eq('system', data.system).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  return result.data ?? { active_reply_engine: 'legacy', reply_engine_revision: null, auto_reply_enabled: false };
});
export const setReplyEngineSelection = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => schema.extend({ engine: z.enum(['legacy', 'engine2']), enabled: z.boolean() }).parse(d)).handler(async ({ data, context }) => {
  const workspace = await context.supabase.from('workspaces').select('system').eq('id', data.workspaceId).single();
  if (workspace.error || workspace.data.system !== data.system) throw new Error('مساحة العمل غير متاحة أو النظام غير مطابق');
  const result = await context.supabase.rpc('set_reply_engine', { _ws: data.workspaceId, _engine: data.engine, _enabled: data.enabled });
  if (result.error) throw new Error(result.error.message);
  return result.data;
});
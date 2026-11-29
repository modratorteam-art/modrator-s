import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { AI_COMPONENTS, ENGINE2_STAGES, ENGINE2_VERSION } from '@/core/engine2/architecture';
import { engine2MediaSchema } from '@/core/engine2/media';
import type { Json } from '@/integrations/supabase/types';
const scopeSchema = z.object({ workspaceId: z.string().uuid(), system: z.enum(['ecommerce','services']) });
const must = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
export const getEngine2 = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.parse(d)).handler(async ({ data, context }) => {
  const prompts = must(await context.supabase.from('engine2_prompts').select('component,prompt,attachments,updated_at').eq('workspace_id', data.workspaceId).eq('system', data.system).order('component').limit(20));
  return { version: ENGINE2_VERSION, stages: ENGINE2_STAGES, prompts: prompts ?? [] };
});
export const saveEngine2Prompt = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ component:z.string(), prompt:z.string().trim().max(24000), attachments: engine2MediaSchema }).refine(d => !!d.prompt || d.attachments.length > 0, 'أضف نصًا أو صوتًا أو صورة للتعليمات').parse(d)).handler(async ({data,context}) => {
  if (!AI_COMPONENTS.some(c => c.key === data.component)) throw new Error('عملية AI غير معروفة');
  const allowed = must(await context.supabase.rpc('has_workspace_role', { _ws: data.workspaceId, _user: context.userId, _roles: ['owner','admin'] }));
  if (!allowed) throw new Error('حفظ التعليمات متاح للمالك والمدير فقط');
  const { prepareEngine2Media } = await import('./engine2-media.server');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const attachments = await prepareEngine2Media(context.supabase, supabaseAdmin, { workspace_id: data.workspaceId, system: data.system }, data.attachments);
  must(await context.supabase.from('engine2_prompts').upsert({ workspace_id:data.workspaceId,system:data.system,component:data.component,prompt:data.prompt,attachments: JSON.parse(JSON.stringify(attachments)) as Json },{onConflict:'workspace_id,system,component'}).select('id').single());
  return {ok:true};
});

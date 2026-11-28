import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { AI_COMPONENTS, ENGINE2_STAGES, ENGINE2_VERSION } from '@/core/engine2/architecture';
const scopeSchema = z.object({ workspaceId: z.string().uuid(), system: z.enum(['ecommerce','services']) });
const must = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
export const getEngine2 = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ runId: z.string().uuid().optional() }).parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase;
  const [runs, prompts, conversations, cards, conditions, steps] = await Promise.all([
    db.from('engine2_runs').select('*').eq('workspace_id', data.workspaceId).eq('system', data.system).order('created_at',{ascending:false}).limit(30),
    db.from('engine2_prompts').select('component,prompt,updated_at').eq('workspace_id', data.workspaceId).eq('system', data.system).order('component').limit(20),
    db.from('conversations').select('id,status,is_test,customers(name)').eq('workspace_id', data.workspaceId).eq('system', data.system).order('last_message_at',{ascending:false}).limit(50),
    db.from('guidance_cards_v2').select('id,customer_trigger,condition_ids,updated_at').eq('workspace_id', data.workspaceId).eq('system', data.system).order('updated_at',{ascending:false}).limit(50),
    db.from('reply_conditions').select('id,category,label,updated_at').eq('workspace_id', data.workspaceId).eq('system', data.system).order('sort_order').limit(200),
    data.runId ? db.from('engine2_steps').select('*').eq('run_id', data.runId).eq('workspace_id', data.workspaceId).eq('system', data.system).order('stage').order('created_at').limit(200) : null,
  ]);
  const selectedRun = data.runId ? must(await db.from('engine2_runs').select('*').eq('id',data.runId).eq('workspace_id', data.workspaceId).eq('system',data.system).maybeSingle()) : null;
  return { version: ENGINE2_VERSION, stages: ENGINE2_STAGES, runs: must(runs) ?? [], selectedRun, prompts: must(prompts) ?? [], conversations: must(conversations) ?? [], cards: must(cards) ?? [], conditions: must(conditions) ?? [], steps: steps ? must(steps) ?? [] : [] };
});
export const saveEngine2Prompt = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ component:z.string(), prompt:z.string().trim().min(1).max(24000) }).parse(d)).handler(async ({data,context}) => {
  if (!AI_COMPONENTS.some(c => c.key === data.component)) throw new Error('عملية AI غير معروفة');
  must(await context.supabase.from('engine2_prompts').upsert({ workspace_id:data.workspaceId,system:data.system,component:data.component,prompt:data.prompt },{onConflict:'workspace_id,system,component'}).select('id').single());
  return {ok:true};
});
export const startEngine2 = createServerFn({ method:'POST' }).middleware([requireSupabaseAuth]).inputValidator((d:unknown) => scopeSchema.extend({ message:z.string().trim().min(1).max(12000),context:z.string().max(40000),conversationId:z.string().uuid().nullable() }).parse(d)).handler(async ({data,context}) => {
  const allowed = must(await context.supabase.rpc('has_workspace_role',{_ws:data.workspaceId,_user:context.userId,_roles:['owner','admin']}));
  if(!allowed) throw new Error('تشغيل المحرك متاح للمالك والمدير فقط');
  const workspace = must(await context.supabase.from('workspaces').select('system').eq('id',data.workspaceId).single());
  if(!workspace) throw new Error('مساحة العمل غير موجودة');
  if(workspace.system!==data.system) throw new Error('النظام لا يطابق مساحة العمل');
  let recent = data.context;
  if(data.conversationId) {
    const conv = must(await context.supabase.from('conversations').select('id').eq('id',data.conversationId).eq('workspace_id',data.workspaceId).eq('system',data.system).single());
    if(!conv) throw new Error('المحادثة غير موجودة');
    const messages = must(await context.supabase.from('messages').select('direction,body').eq('conversation_id',conv.id).eq('workspace_id',data.workspaceId).eq('system',data.system).order('created_at',{ascending:false}).limit(20));
    recent = JSON.stringify((messages??[]).reverse());
  }
  const {supabaseAdmin} = await import('@/integrations/supabase/client.server');
  const run = must(await supabaseAdmin.from('engine2_runs').insert({workspace_id:data.workspaceId,system:data.system,created_by:context.userId,message:data.message,context:recent,conversation_id:data.conversationId,version:ENGINE2_VERSION}).select('id').single());
  if(!run) throw new Error('تعذر حفظ التشغيل');
  return {runId:run.id};
});
export const performEngine2 = createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator((d:unknown)=>scopeSchema.extend({runId:z.string().uuid(),allowActions:z.boolean()}).parse(d)).handler(async ({data,context})=>{
  const allowed = must(await context.supabase.rpc('has_workspace_role',{_ws:data.workspaceId,_user:context.userId,_roles:['owner','admin']}));
  if(!allowed) throw new Error('لا تملك صلاحية التشغيل');
  const run = must(await context.supabase.from('engine2_runs').select('*').eq('id',data.runId).eq('workspace_id',data.workspaceId).eq('system',data.system).eq('created_by',context.userId).single());
  if(!run) throw new Error('التشغيل غير موجود');
  if(run.status!=='running') throw new Error('هذا التشغيل انتهى بالفعل');
  const {supabaseAdmin} = await import('@/integrations/supabase/client.server');
  const {executeEngine2} = await import('./engine2.server');
  return executeEngine2(context.supabase,supabaseAdmin,run,data.allowActions);
});

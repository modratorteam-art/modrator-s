import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { conditionSchema, guidance2Schema, verifyConditionScope } from '@/core/engine2/sources';
import type { Attachment } from '@/core/media';
import type { Database, Json } from '@/integrations/supabase/types';
import type { SupabaseClient } from '@supabase/supabase-js';

async function prepareMedia(db: SupabaseClient<Database>, atts: Attachment[], workspaceId: string, system: string): Promise<Json> {
  if (!atts.length) return [];
  if (system !== 'ecommerce' && system !== 'services') throw new Error('نظام غير صالح');
  const { prepareEngine2Media } = await import('./engine2-media.server');
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  return JSON.parse(JSON.stringify(await prepareEngine2Media(db, supabaseAdmin, { workspace_id: workspaceId, system }, atts))) as Json;
}

const scopeSchema = z.object({ workspaceId: z.string().uuid(), system: z.enum(['ecommerce', 'services']) });
const must = <T>(result: { data: T; error: { message: string } | null }) => { if (result.error) throw new Error(result.error.message); return result.data; };

export const getEngine2Sources = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase;
  const cards = [];
  const conditions = [];
  for (let from = 0; ; from += 500) {
    const rows = must(await db.from('guidance_cards_v2').select('*').eq('workspace_id', data.workspaceId).eq('system', data.system).order('updated_at', { ascending: false }).order('id').range(from, from + 499)) ?? [];
    cards.push(...rows);
    if (rows.length < 500) break;
  }
  for (let from = 0; ; from += 500) {
    const rows = must(await db.from('reply_conditions').select('*').eq('workspace_id', data.workspaceId).eq('system', data.system).order('sort_order').order('id').range(from, from + 499)) ?? [];
    conditions.push(...rows);
    if (rows.length < 500) break;
  }
  return { cards, conditions };
});
export const saveGuidance2 = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ id: z.string().uuid().optional(), card: guidance2Schema }).parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase;
  const conditions = must(await db.from('reply_conditions').select('id').eq('workspace_id', data.workspaceId).eq('system', data.system).in('id', data.card.condition_ids)) ?? [];
  verifyConditionScope(data.card.condition_ids, conditions);
  const scope = { workspace_id: data.workspaceId, system: data.system };
  const [trigger_attachments, reply_attachments, action_attachments] = await Promise.all([
    prepareMedia(db, data.card.trigger_attachments, data.workspaceId, data.system),
    prepareMedia(db, data.card.reply_attachments, data.workspaceId, data.system),
    prepareMedia(db, data.card.action_attachments, data.workspaceId, data.system),
  ]);
  const card = { ...data.card, trigger_attachments, reply_attachments, action_attachments };
  const row = data.id
    ? must(await db.from('guidance_cards_v2').update(card).eq('id', data.id).eq('workspace_id', data.workspaceId).eq('system', data.system).select('*').single())
    : must(await db.from('guidance_cards_v2').insert({ ...scope, ...card }).select('*').single());
  return row;
});
export const saveReplyCondition = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ id: z.string().uuid().optional(), condition: conditionSchema }).parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase;
  const condition = { ...data.condition, attachments: await prepareMedia(db, data.condition.attachments, data.workspaceId, data.system) };
  return data.id
    ? must(await db.from('reply_conditions').update(condition).eq('id', data.id).eq('workspace_id', data.workspaceId).eq('system', data.system).select('*').single())
    : must(await db.from('reply_conditions').insert({ workspace_id: data.workspaceId, system: data.system, ...condition }).select('*').single());
});
export const deleteEngine2Source = createServerFn({ method: 'POST' }).middleware([requireSupabaseAuth]).inputValidator((d: unknown) => scopeSchema.extend({ id: z.string().uuid(), kind: z.enum(['card', 'condition']) }).parse(d)).handler(async ({ data, context }) => {
  const db = context.supabase;
  if (data.kind === 'condition') {
    const linked = must(await db.from('guidance_cards_v2').select('id').eq('workspace_id', data.workspaceId).eq('system', data.system).contains('condition_ids', [data.id]).limit(1));
    if (linked?.length) throw new Error('الضابط مرتبط ببطاقة؛ غيّر ضوابط البطاقة قبل حذفه');
  }
  const table = data.kind === 'card' ? 'guidance_cards_v2' : 'reply_conditions';
  const rows = must(await db.from(table).delete().eq('id', data.id).eq('workspace_id', data.workspaceId).eq('system', data.system).select('id'));
  if (!rows?.length) throw new Error('السجل غير موجود أو غير مسموح بحذفه');
  return { ok: true };
});
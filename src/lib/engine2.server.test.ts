import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { executeEngine2 } from './engine2.server';
import { processEvent } from './engine.server';

const mocks = vi.hoisted(() => ({ understand: vi.fn(), write: vi.fn(), action: vi.fn(), admin: { db: null as unknown } }));
vi.mock('@/integrations/supabase/client.server', () => ({ get supabaseAdmin() { return mocks.admin.db; } }));
vi.mock('@/core/ai/lovable.server', () => ({ understandMessage: mocks.understand, draftFinalReply: mocks.write }));
vi.mock('./billing.server', () => ({ billedAiCall: async (_scope: unknown, _op: unknown, call: () => Promise<unknown>) => call() }));
vi.mock('./record-actions.server', () => ({ executeRecordAction: mocks.action }));
vi.mock('./lease.server', () => ({ withConversationLease: async (_id: string, work: (lease: { confirm: () => Promise<boolean> }) => Promise<unknown>) => work({ confirm: async () => true }) }));
type Row = Record<string, unknown>;
const scope = { workspace_id: 'workspace', system: 'ecommerce' };
const run = { id:'run', ...scope, conversation_id:'conv', engine_revision:'revision', message:'كم السعر؟', context:'', created_by:'owner', status:'running', version:'test', message_id:null, event_id:null, created_at:'2026-11-28T18:00:00Z', updated_at:'2026-11-28T18:00:00Z', final_reply:null, error:null } as Database['public']['Tables']['engine2_runs']['Row'];

function fixture() {
  let sequence = 0;
  const tables: Record<string, Row[]> = {
    engine2_steps: [], engine2_runs: [{...run}], engine_events: [], reply_drafts: [], workspace_members: [{workspace_id:'workspace',role:'owner',status:'active',user_id:'owner'}],
    system_settings: [{...scope,active_reply_engine:'engine2',reply_engine_revision:'revision',ai_tone:'مصري'}],
    conversations: [{id:'conv',...scope,customer_id:'customer',item_id:'item',order_id:null,is_test:false}],
    customers: [{id:'customer',...scope,status:'active',name:'عميل',is_test:false}, {id:'other-customer',...scope,status:'active',name:'خارج المحادثة'}],
    orders: [{id:'own-order',...scope,status:'pending',created_at:'2026-11-28',customer_id:'customer',is_test:false,is_active:true}, {id:'other-order',...scope,status:'pending',created_at:'2026-11-28',customer_id:'other-customer',is_test:false,is_active:true}],
    catalog_items: [{id:'item',...scope,status:'active',name:'الحقيبة',price:220}, {id:'foreign-item',workspace_id:'other',system:'ecommerce',status:'active',name:'خارج المساحة'}],
    item_variants: [], item_knowledge: [],
    messages: [{id:'message',...scope,conversation_id:'conv',direction:'inbound',body:'كم السعر؟',attachments:[],created_at:'2026-11-28T18:00:00Z'}, {id:'foreign-message',...scope,conversation_id:'other-conv',direction:'inbound',body:'x',attachments:[],created_at:'2026-11-28T18:00:00Z'}],
    engine2_prompts: [{...scope,component:'nominate',prompt:'OWNER-SAVED-INSTRUCTION'}, {workspace_id:'other',system:'ecommerce',component:'nominate',prompt:'FOREIGN-INSTRUCTION'}],
    guidance_cards_v2: [{id:'card',...scope,customer_trigger:'سؤال السعر',reply_text:'الرد المعتمد',condition_ids:['condition']}, {id:'foreign-card',workspace_id:'other',system:'ecommerce',customer_trigger:'خارج المساحة',reply_text:'FOREIGN-REPLY',condition_ids:['foreign-condition']}],
    reply_conditions: [{id:'condition',...scope,category:'product',label:'العميل يسأل عن الحقيبة'}, {id:'foreign-condition',workspace_id:'other',system:'ecommerce',category:'product',label:'خارج المساحة'}],
  };
  const errors = { conversationUpdate: false };
  const signed = vi.fn().mockResolvedValue({ data: { signedUrl: 'https://example.test/file' }, error: null });
  const db = { storage: { from: () => ({ createSignedUrl: signed }) }, from(table: string) {
    const source = tables[table] ??= [];
    const filters: ((row: Row) => boolean)[] = [];
    const sorts: {key: string; ascending: boolean}[] = [];
    let inserted: Row | null = null;
    let patch: Row | null = null;
    let start = 0, limit = Infinity;
    const result = (single = false) => {
      if (patch && table === 'conversations' && errors.conversationUpdate) return { data: null, error: { message: 'transfer failed' } };
      const rows = (inserted ? [inserted] : source.filter(row => filters.every(f => f(row))).sort((a,b) => {
        for (const s of sorts) { const cmp = String(a[s.key] ?? '').localeCompare(String(b[s.key] ?? '')); if (cmp) return s.ascending ? cmp : -cmp; }
        return 0;
      })).slice(start, start + limit);
      if (patch) for (const row of rows) Object.assign(row, patch);
      return { data: single ? rows[0] ?? null : rows, error: null };
    };
    const q = {
      select: (_value?: string) => q,
      eq: (key: string, value: unknown) => { filters.push(r => r[key] === value); return q; },
      in: (key: string, values: unknown[]) => { filters.push(r => values.includes(r[key])); return q; },
      order: (key: string, opts?: {ascending?: boolean}) => { sorts.push({key,ascending:opts?.ascending ?? true}); return q; },
      limit: (n: number) => { limit = n; return q; },
      range: (from: number, to: number) => { start = from; limit = to - from + 1; return q; },
      insert: (value: Row) => { inserted = { id: `step-${++sequence}`, status:'running', created_at:'2026-11-28T18:00:00Z', ...value }; source.push(inserted); return q; },
      update: (value: Row) => { patch = value; return q; },
      single: () => Promise.resolve(result(true)),
      maybeSingle: () => Promise.resolve(result(true)),
      then: (resolve: (r: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return q;
  } } as unknown as SupabaseClient<Database>;
  return { db, tables, errors, signed };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.understand.mockImplementation(async (prompt: string) => {
    const format = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1)) as Row;
    let raw: Row;
    if ('candidates' in format) raw = {candidates:[{id:'card',reason:'متعلق بالسعر'}]};
    else if ('evaluations' in format) raw = {evaluations:[{id:'card',reason:'منطبق',conditions:[{id:'condition',status:'matched',reason:'سؤال المنتج'}]}]};
    else if ('decisions' in format) raw = {summary:'إجابة',decisions:[{decision:'الرد بالمعلومات',purpose:'إجابة',action:'',inputs:{},conditions:[],missing_data:[],expected_result:'رد'}]};
    else raw = Object.fromEntries(Object.keys(format).map(k => [k, k === 'المنتج' ? 'الحقيبة' : 'غير محدد']));
    return {raw,usage:{inputTokens:1,outputTokens:1}};
  });
  mocks.write.mockResolvedValue({text:'الرد النهائي',usage:{inputTokens:1,outputTokens:1}});
});
describe('independent engine server persisted flow', () => {
  it('persists the original trigger and separate product scope and sends current request fields to nomination', async () => {
    const f = fixture();
    const card = f.tables['guidance_cards_v2']?.[0];
    if (!card) throw new Error('missing card');
    card['catalog_items'] = { id: 'item', name: 'شنطة باسوورد' };
    const result = await executeEngine2(f.db, f.db, { ...run, message: 'أنا أريد سعرًا' }, false);
    expect(result.status).toBe('done');
    const nomination = f.tables['engine2_steps']?.find(s => s['component'] === 'ai_nominate')?.['inputs'];
    expect(nomination).toMatchObject({ input: {
      customer_request: { message: 'أنا أريد سعرًا' },
      index: [{ id: 'card', name: 'سؤال السعر', product: { id: 'item', name: 'شنطة باسوورد' } }],
    } });
    expect(f.tables['engine2_runs']?.[0]).toMatchObject({ status: 'done', final_reply: 'الرد النهائي' });
  });
  it.each(['pending','review','confirmed','deferred','shipped'])('retrieves only latest active %s and latest closed, excluding other scopes and hidden records', async status => {
    const f = fixture();
    const own = { ...scope, customer_id:'customer', is_test:false, is_active:true };
    f.tables['orders'] = [
      { ...own, id:'older-active',status:'pending',created_at:'2026-11-20' },
      { ...own, id:'latest-active',status,created_at:'2026-11-25',order_items:[{quantity:2}] },
      { ...own, id:'older-closed',status:'delivered',created_at:'2026-11-21' },
      { ...own, id:'latest-closed',status:'partially_returned',created_at:'2026-11-26' },
      { ...own, id:'hidden',status:'confirmed',created_at:'2026-11-29',is_active:false },
      { ...own, id:'test',status:'delivered',created_at:'2026-11-29',is_test:true },
      { ...own, id:'foreign',status:'confirmed',created_at:'2026-11-29',customer_id:'other' },
      { ...own, id:'other-workspace',status:'confirmed',created_at:'2026-11-29',workspace_id:'other' },
      { ...own, id:'other-system',status:'delivered',created_at:'2026-11-29',system:'services' },
    ];
    expect((await executeEngine2(f.db,f.db,run,false)).status).toBe('done');
    const result = f.tables['engine2_steps']?.find(s => s['component'] === 'customer_records')?.['outputs'] as {values:{records:{id:string}[];latest_active_order:{id:string};latest_closed_order:{id:string}}};
    expect(result.values.records.map(r => r.id)).toEqual(['latest-active','latest-closed']);
    expect(result.values.latest_active_order.id).toBe('latest-active');
    expect(result.values.latest_closed_order.id).toBe('latest-closed');
  });
  it.each(['delivered','returned','cancelled','partially_delivered','partially_returned'])('includes latest closed %s independently from newer active orders', async status => {
    const f = fixture();
    f.tables['orders'] = [{...scope,id:'closed',customer_id:'customer',status,is_test:false,is_active:true,created_at:'2026-11-20'}, {...scope,id:'active',customer_id:'customer',status:'pending',is_test:false,is_active:true,created_at:'2026-11-28'}];
    expect((await executeEngine2(f.db,f.db,run,false)).status).toBe('done');
    const output = f.tables['engine2_steps']?.find(s => s['component'] === 'customer_records')?.['outputs'];
    expect(output).toMatchObject({values:{latest_closed_order:{id:'closed'},latest_active_order:{id:'active'}}});
  });
  it('carries official status and draft directly, and exposes only scoped category conditions to extraction', async () => {
    const f = fixture();
    const conv = f.tables['conversations']?.[0]; if (!conv) throw new Error('missing conversation');
    conv['status']='open'; conv['order_draft']={quantity:2};
    f.tables['reply_conditions']?.push({id:'customer-condition',...scope,category:'customer',label:'تاجر'}, {id:'conversation-condition',...scope,category:'conversation',label:'بداية محادثة'}, {id:'foreign-condition2',workspace_id:'foreign',system:'ecommerce',category:'customer',label:'سري'});
    expect((await executeEngine2(f.db,f.db,run,false)).status).toBe('done');
    const extraction = f.tables['engine2_steps']?.find(s => s['component'] === 'ai_customer')?.['inputs'] as {input:{classification_conditions:{id:string}[]}};
    expect(extraction.input.classification_conditions.map(c => c.id)).toEqual(['customer-condition']);
    const read = f.tables['engine2_steps']?.find(s => s['component'] === 'customer_records')?.['outputs'];
    expect(read).toMatchObject({values:{conversation:{status:'open',order_draft:{quantity:2}}}});
    const index = f.tables['engine2_steps']?.find(s => s['component'] === 'information_index')?.['outputs'];
    expect(index).toEqual([{id:'card',name:'سؤال السعر'}]);
  });
  it('persists all eleven stages, their components, prompts and final reply using scoped data', async () => {
    const f = fixture();
    const result = await executeEngine2(f.db, f.db, run, false);
    expect(result.status).toBe('done');
    expect(f.tables['engine2_steps']?.filter(x => x['component'] === 'stage').map(x => x['stage'])).toEqual([1,2,3,4,5,6,7,8,9,10,11]);
    expect(f.tables['engine2_runs']?.[0]).toMatchObject({status:'done',final_reply:'الرد النهائي'});
    const nomination = f.tables['engine2_steps']?.find(x => x['component'] === 'ai_nominate');
    expect(nomination?.['inputs']).toMatchObject({prompt_source:'saved',prompt:expect.stringContaining('OWNER-SAVED-INSTRUCTION')});
    expect(JSON.stringify(nomination?.['inputs'])).not.toContain('FOREIGN-');
    expect(JSON.stringify(nomination?.['inputs'])).not.toContain('الرد المعتمد');
    const customer = f.tables['engine2_steps']?.find(x => x['component'] === 'customer_records')?.['outputs'];
    expect(customer).toMatchObject({key:'customer_records',values:{customer:{id:'customer'},records:[{id:'own-order'}]}});
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it('does not perform a real action when the run is a preview', async () => {
    const f = fixture();
    const original = mocks.understand.getMockImplementation();
    mocks.understand.mockImplementation(async (prompt: string, input: string) => {
      if (prompt.includes('"decisions"')) return {raw:{summary:'طلب',decisions:[{decision:'بدء إجراء',purpose:'طلب',action:'create_order',inputs:{},conditions:[],missing_data:[],expected_result:'طلب'}]},usage:{}};
      return original?.(prompt,input);
    });
    const result = await executeEngine2(f.db, f.db, run, false);
    expect(result.status).toBe('done');
    expect(mocks.action).not.toHaveBeenCalled();
    const execution = f.tables['engine2_steps']?.find(x => x['stage'] === 10 && x['component'] === 'stage')?.['outputs'];
    expect(execution).toMatchObject({results:[{execution_status:'متوقف',confirmed:false,executed_action:'لا يوجد'}]});
  });
  it('stops without AI calls when automatic replies are stopped', async () => {
    const f = fixture();
    const setting = f.tables['system_settings']?.[0];
    if (!setting) throw new Error('missing fixture');
    setting['active_reply_engine'] = 'off';
    await expect(executeEngine2(f.db, f.db, run, true)).rejects.toThrow('المحرك أغلق');
    expect(mocks.understand).not.toHaveBeenCalled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it('refuses to run on a message that belongs to another conversation', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const result = await executeEngine2(f.db, f.db, { ...run, message_id: 'foreign-message' }, true);
    expect(result).toMatchObject({ status: 'failed', error: expect.stringContaining('لا تنتمي') });
    expect(mocks.understand).not.toHaveBeenCalled();
    expect(mocks.action).not.toHaveBeenCalled();
  });
  it('answers every consecutive customer message together: none is dropped when older processing is cancelled', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const voice = { kind: 'audio', path: 'workspace/conv/v.mp3', mime: 'audio/mpeg', understood: 'العنوان شارع النيل 10' };
    f.tables['messages'] = [
      { id: 'old-in', ...scope, conversation_id: 'conv', direction: 'inbound', body: 'سؤال قديم', attachments: [], created_at: '2026-11-28T17:00:00Z' },
      { id: 'old-out', ...scope, conversation_id: 'conv', direction: 'outbound', body: 'رد قديم', attachments: [], created_at: '2026-11-28T17:01:00Z' },
      { id: 'b1', ...scope, conversation_id: 'conv', direction: 'inbound', body: 'عايز اتنين', attachments: [], created_at: '2026-11-28T18:00:00Z' },
      { id: 'b2', ...scope, conversation_id: 'conv', direction: 'inbound', body: 'اسمي أحمد', attachments: [voice], created_at: '2026-11-28T18:00:01Z' },
      { id: 'message', ...scope, conversation_id: 'conv', direction: 'inbound', body: 'والرقم 01012345678', attachments: [], created_at: '2026-11-28T18:00:02Z' },
    ];
    await processEvent(f.db, null, { conversationId: 'conv', eventType: 'customer_message', text: 'والرقم 01012345678', messageId: 'message', dedupeKey: 'burst' });
    const saved = f.tables['engine2_runs']!.find(r => r['message_id'] === 'message')!;
    for (const body of ['عايز اتنين', 'اسمي أحمد', 'والرقم 01012345678']) expect(String(saved['message'])).toContain(body);
    expect(JSON.stringify(saved['attachments'])).toContain('العنوان شارع النيل 10');
    expect(String(saved['context'])).toContain('سؤال قديم');
    expect(String(saved['context'])).not.toContain('عايز اتنين');
  });
  it('routes a real inbound only through the approved engine and persists its reply draft', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'كم السعر؟',messageId:'message',dedupeKey:'inbound'});
    expect(result.drafts).toHaveLength(1);
    expect(mocks.understand).toHaveBeenCalledTimes(10);
    expect(f.tables['reply_drafts']?.[0]).toMatchObject({body:'الرد النهائي',sources:{engine:'engine2',revision:'revision'},message_id:'message'});
  });
  it('does not run or create drafts when stopped', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const settings = f.tables['system_settings']?.[0]; if (!settings) throw new Error('missing fixture');
    settings['active_reply_engine'] = 'off';
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'رسالة',dedupeKey:'off'});
    expect(result.drafts).toEqual([]);
    expect(mocks.understand).not.toHaveBeenCalled();
  });
  it('drops an unapproved attachment pick and still sends the text reply', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    mocks.write.mockResolvedValue({text: JSON.stringify({text:'صورة',attachment_paths:['invented.jpg']}),usage:{}});
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'صورة',messageId:'message',dedupeKey:'image'});
    expect(result.workflow?.status).toBe('completed');
    expect(f.tables['reply_drafts']?.[0]).toMatchObject({attachments:[],body:'صورة'});
  });
  it('checks the selected approved file exists and holds it if removed', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const card = f.tables['guidance_cards_v2']?.[0]; if (!card) throw new Error('missing card');
    const path = 'workspace/guidance/ecommerce/photo.jpg';
    card['reply_attachments'] = [{kind:'image',path,mime:'image/jpeg'}];
    f.signed.mockResolvedValue({data:null,error:{message:'not found'}});
    mocks.write.mockResolvedValue({text:JSON.stringify({text:'',attachment_paths:[path]}),usage:{}});
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'صورة',messageId:'message',dedupeKey:'removed'});
    expect(result.workflow?.status).toBe('handover');
    expect(f.signed).toHaveBeenCalledWith(path,60);
    expect(result.drafts).toEqual([]);
  });
  it('keeps a valid approved image on the final draft after checking storage', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    const card = f.tables['guidance_cards_v2']?.[0]; if (!card) throw new Error('missing card');
    const attachment = {kind:'image',path:'workspace/guidance/ecommerce/photo.jpg',mime:'image/jpeg'};
    card['reply_attachments'] = [attachment];
    mocks.write.mockResolvedValue({text:JSON.stringify({text:'صورة',attachment_paths:[attachment.path]}),usage:{}});
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'صورة',messageId:'message',dedupeKey:'valid-image'});
    expect(result.drafts).toHaveLength(1);
    expect(f.signed).toHaveBeenCalledWith(attachment.path,60);
    expect(f.tables['reply_drafts']?.[0]).toMatchObject({body:'صورة',attachments:[attachment]});
  });
  it('saves and verifies needs_human and the explicit reason for technical failure', async () => {
    const f = fixture(); mocks.admin.db = f.db;
    mocks.write.mockRejectedValue(new Error('provider unavailable'));
    const result = await processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'سؤال',messageId:'message',dedupeKey:'failure'});
    expect(result.workflow?.status).toBe('handover');
    expect(f.tables['conversations']?.[0]).toMatchObject({status:'needs_human',auto_reply_paused:true,pause_reason:expect.stringContaining('provider unavailable')});
    expect(f.tables['conversation_events']?.[0]).toMatchObject({conversation_id:'conv',event:'handover'});
  });
  it('never reports successful handover when saving the conversation failed', async () => {
    const f = fixture(); mocks.admin.db = f.db; f.errors.conversationUpdate = true;
    mocks.write.mockRejectedValue(new Error('provider unavailable'));
    await expect(processEvent(f.db,null,{conversationId:'conv',eventType:'customer_message',text:'سؤال',dedupeKey:'transfer-failure'})).rejects.toThrow('transfer failed');
  });
});
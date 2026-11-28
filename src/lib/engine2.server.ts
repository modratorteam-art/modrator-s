import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { AI_COMPONENTS, ENGINE2_VERSION } from '@/core/engine2/architecture';
import { runPipeline, type ActionDecision, type Execution, type ObjectData, type Information } from '@/core/engine2/pipeline';
import type { UnifiedFile } from '@/core/engine/stage23';
import type { Stage4Result } from '@/core/engine/stage4';
import { pickItems } from '@/core/engine/stage23';
import { billedAiCall } from './billing.server';
import { understandMessage, draftFinalReply } from '@/core/ai/lovable.server';
import { executeStage5 } from './stage5-actions.server';
import { withConversationLease } from './lease.server';

type DB = SupabaseClient<Database>;
type Run = Database['public']['Tables']['engine2_runs']['Row'];
type Conv = Database['public']['Tables']['conversations']['Row'];
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v ?? null)) as Json;
const obj = (v: unknown): ObjectData => v && typeof v === 'object' && !Array.isArray(v) ? v as ObjectData : {};
const must = <T>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };
async function pages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += 500) {
    const rows = must(await read(from, from + 499)) ?? [];
    all.push(...rows);
    if (rows.length < 500) return all;
  }
}
export async function executeEngine2(db: DB, admin: DB, run: Run, allowActions: boolean) {
  const scope = { workspace_id: run.workspace_id, system: run.system };
  const conv = run.conversation_id ? must(await db.from('conversations').select('*').eq('id', run.conversation_id).eq('workspace_id', run.workspace_id).eq('system', run.system).single()) : null;
  // A unique claim prevents simultaneous or repeated executions of the same run, including paid calls.
  const claim = await admin.from('engine2_steps').insert({ ...scope, run_id: run.id, stage: 1, component: 'claim', status: 'done', inputs: {}, outputs: { version: ENGINE2_VERSION, allow_actions: allowActions }, duration_ms: 0 });
  if (claim.error) throw new Error('هذا التشغيل بدأ بالفعل؛ افتح نتائجه أو ابدأ تشغيلًا جديدًا');
  const trace = async <T>(stage: number, component: string, inputs: unknown, work: () => Promise<T>): Promise<T> => {
    const row = must(await admin.from('engine2_steps').insert({ ...scope, run_id: run.id, stage, component, status: 'running', inputs: json(inputs) }).select('id').single());
    if (!row) throw new Error('تعذر تسجيل المكوّن');
    const start = Date.now();
    try {
      const out = await work();
      must(await admin.from('engine2_steps').update({ status: 'done', outputs: json(out), duration_ms: Date.now() - start }).eq('id', row.id));
      return out;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'تعذرت العملية';
      await admin.from('engine2_steps').update({ status: 'failed', error: message, duration_ms: Date.now() - start }).eq('id', row.id);
      throw e;
    }
  };
  try {
    const [prompts, settings] = await Promise.all([
      db.from('engine2_prompts').select('component,prompt,updated_at').eq('workspace_id', run.workspace_id).eq('system', run.system),
      db.from('system_settings').select('ai_tone,ai_language,ai_instructions').eq('workspace_id', run.workspace_id).eq('system', run.system).maybeSingle(),
    ]);
    const saved = must(prompts) ?? [];
    const style = must(settings);
    const instruction = (key: string) => saved.find(x => x.component === key)?.prompt ?? AI_COMPONENTS.find(x => x.key === key)?.prompt ?? '';
    let selectedItems: { id: string; name: string }[] = [];
    let approved: Information[] = [];
    const read = async (key: string, aiTable: ObjectData): Promise<ObjectData> => {
      if (key === 'product_records') {
        const all = await pages((from, to) => db.from('catalog_items').select('id,name').eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').order('id').range(from, to));
        const product = obj(aiTable['product_order'])['المنتج'];
        selectedItems = pickItems(all, typeof product === 'string' ? product : '', conv?.item_id ?? null);
        const ids = selectedItems.map(x => x.id);
        const [products, variants, knowledge, order] = await Promise.all([
          ids.length ? db.from('catalog_items').select('id,name,summary,description,price,currency,attributes').in('id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active') : null,
          ids.length ? pages((from, to) => db.from('item_variants').select('item_id,name,option_type,price,stock,notes,attributes').in('item_id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').order('id').range(from, to)) : [],
          ids.length ? pages((from, to) => db.from('item_knowledge').select('item_id,kind,title,body').in('item_id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).order('id').range(from, to)) : [],
          conv?.customer_id && conv.order_id ? db.from('orders').select('*,order_items(*)').eq('id', conv.order_id).eq('customer_id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_active', true).maybeSingle() : null,
        ]);
        return { products: (products ? must(products) ?? [] : []).map(p => ({ ...p, المتغيرات: variants.filter(v => v.item_id === p.id), معلومات_المنتج: knowledge.filter(k => k.item_id === p.id) })), order: order ? must(order) : null };
      }
      if (key === 'customer_records') {
        if (!conv?.customer_id) return { customer: null, records: [], interactions: [], reason: 'لا يوجد عميل موثوق مرتبط بهذه المعاينة' };
        const customer = must(await db.from('customers').select('*').eq('id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').maybeSingle());
        if (!customer) return { customer: null, records: [], interactions: [] };
        const [records, interactions] = await Promise.all([
          run.system === 'ecommerce'
            ? pages((from, to) => db.from('orders').select('*,order_items(*)').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_test', conv.is_test).eq('is_active', true).order('created_at', { ascending: false }).order('id').range(from, to))
            : pages((from, to) => db.from('bookings').select('*').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_active', true).order('created_at', { ascending: false }).order('id').range(from, to)),
          db.from('conversations').select('id,status,last_message_at,channel').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_test', conv.is_test).order('last_message_at', { ascending: false }).limit(30),
        ]);
        return { customer, records, interactions: must(interactions) };
      }
      const cards = await pages((from, to) => db.from('guidance_cards_v2').select('id,customer_trigger,condition_ids,updated_at').eq('workspace_id', run.workspace_id).eq('system', run.system).order('id').range(from, to));
      return { axes: { topic: aiTable['topic'], objections: aiTable['objections'], actions: aiTable['actions'], conversation: aiTable['conversation'] }, index: cards.map(x => ({ id: x.id, topic: 'بطاقات التوجيه 2', topic_id: 'guidance_cards_v2', section: 'سؤال العميل', name: x.customer_trigger, condition_ids: x.condition_ids, updated_at: x.updated_at })) };
    };
    const execute = async (d: ActionDecision, finalTable: ObjectData): Promise<Execution> => {
      const action = d.action || (d.decision === 'تصعيد لموظف بشري' ? 'escalate' : '');
      const needsAction = !!action || ['بدء إجراء', 'استكمال إجراء قائم'].includes(d.decision);
      const base = { executed_decision: d.decision, executed_action: 'لا يوجد', resulting_data: {}, confirmed: false, failure_reason: '', next_step: 'تمرير' };
      if (!needsAction) return { ...base, execution_status: 'نجح', execution_result: 'تم التحقق من القرار وتمرير المعلومات دون تنفيذ إجراء', confirmed: true };
      const validation = await trace(10, `validate_${d.decision}`, { action, inputs: d.inputs, allowActions }, async () => {
        if (!allowActions || !conv) return 'المعاينة لا تنفذ إجراءات؛ اختر محادثة واسمح بالتنفيذ صراحة';
        if (!action) return 'لم يحدد إجراء قابل للتنفيذ';
        if (d.missing_data.length) return `بيانات ناقصة: ${d.missing_data.join('، ')}`;
        if (!['update_customer','create_order','update_order','cancel_order','create_booking','update_booking','cancel_booking','escalate'].includes(action)) return 'الإجراء غير مدعوم';
        return '';
      });
      if (validation || !conv) return { ...base, execution_status: 'متوقف', execution_result: 'لم يتم تنفيذ الإجراء', failure_reason: validation, next_step: 'استكمال' };
      const code = obj(finalTable['code_table']);
      const productRows = obj(code['product_records'])['products'];
      const products = Array.isArray(productRows) ? productRows.map(obj) : [];
      const customer = obj(code['customer_records']);
      const unified: UnifiedFile = {
        الجزء_الأول_بيانات_المنتج: products,
        الجزء_الثاني_بيانات_صفحة_الدمج: approved.map(i => ({ القسم: 'بطاقات التوجيه 2', معرف_القسم: 'guidance_cards_v2', الأقسام_الداخلية: [{ القسم_الداخلي: 'الرد', معرف_القسم_الداخلي: 'reply', المعلومات: [{ اسم_المعلومة: i.customer_trigger, معرف_المعلومة: i.id, قيمة_المعلومة: i.reply_text, ضوابط_الاستخدام: { متى_تستخدم: i.conditions.map(x => x.label).join('، '), متى_لا_تستخدم: '', شروط_وضوابط_الاستخدام: i.conditions.map(x => x.label).join('، '), مع_من_تستخدم: '', مع_من_لا_تستخدم: '' }, إعدادات_المعلومة: { الأولوية: '', الحالة: 'active', طريقة_الحصول: 'guidance_cards_v2', تاريخ_آخر_تحديث: '' } }] }] })),
        بيانات_طلب_العميل: { العميل: customer['customer'], ...(run.system === 'ecommerce' ? { الطلبات: customer['records'] } : { الحجوزات: customer['records'] }) },
        نتائج_المرحلة_الأولى: Object.fromEntries(Object.values(obj(finalTable['ai_table'])).flatMap(g => Object.entries(obj(g)).filter((x): x is [string, string] => typeof x[1] === 'string'))),
      };
      const stage4: Stage4Result = { situation_summary: d.purpose, decisions: [d.decision], rejected_decisions: [], decision_details: [{ decision: d.decision, required: d.purpose, purpose: d.purpose }], decision_order: [d.decision], required_info: d.missing_data, execution_requirements: { requires_action: true, action, inputs: d.inputs, conditions: d.conditions, missing_data: d.missing_data, expected_result: d.expected_result }, reasons: d.purpose, warnings_and_constraints: [], data_discrepancy: 'لا يوجد' };
      const result = await trace(10, `perform_${d.decision}`, { action, inputs: d.inputs }, () => withConversationLease(conv.id, async lease => {
        if (!(await lease.confirm())) throw new Error('تعذر تأكيد حجز المحادثة قبل الإجراء');
        if (conv.order_id && conv.customer_id) {
          const order = must(await db.from('orders').select('id').eq('id', conv.order_id).eq('customer_id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).maybeSingle());
          if (!order) return { ...base, execution_status: 'متوقف', execution_result: 'الطلب المرتبط لا يخص العميل الحالي', failure_reason: 'مرجع الطلب غير صالح', next_step: 'تصعيد' };
        }
        if (action === 'update_booking' || action === 'cancel_booking') {
          const bookingId = d.inputs['booking_id'];
          if (typeof bookingId !== 'string' || !conv.customer_id) return { ...base, execution_status: 'متوقف', execution_result: 'الحجز غير محدد', failure_reason: 'معرف الحجز والعميل مطلوبان', next_step: 'استكمال' };
          const current = must(await db.from('bookings').select('*').eq('id', bookingId).eq('customer_id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_active', true).maybeSingle());
          if (!current || !['pending','confirmed'].includes(current.status)) return { ...base, execution_status: 'متوقف', execution_result: 'حالة الحجز لا تسمح بالتعديل', failure_reason: 'الحجز غير متاح', next_step: 'تصعيد' };
          const patch: Database['public']['Tables']['bookings']['Update'] = action === 'cancel_booking' ? { status: 'cancelled' } : {};
          if (action === 'update_booking') {
            const scheduled = d.inputs['scheduled_at'];
            if (typeof scheduled !== 'string' || !Number.isFinite(Date.parse(scheduled))) return { ...base, execution_status: 'متوقف', execution_result: 'موعد الحجز غير صالح', failure_reason: 'موعد حجز صالح مطلوب', next_step: 'استكمال' };
            patch.scheduled_at = scheduled;
          }
          const savedBooking = must(await admin.from('bookings').update(patch).eq('id', current.id).eq('workspace_id', run.workspace_id).eq('system', run.system).in('status',['pending','confirmed']).select('id,status,scheduled_at').maybeSingle());
          return { ...base, executed_action: action, execution_status: savedBooking ? 'نجح' : 'متوقف', execution_result: savedBooking ? 'تم حفظ الحجز والتحقق من القيم المحفوظة' : 'تغير الحجز قبل الحفظ', resulting_data: savedBooking, confirmed: !!savedBooking, next_step: savedBooking ? 'تسليم' : 'تصعيد' };
        }
        return executeStage5(db, conv, stage4, unified, selectedItems.length === 1 ? selectedItems[0]?.id ?? null : conv.item_id);
      }));
      return trace(10, `verify_${d.decision}`, result, async () => result);
    };
    const result = await runPipeline({ trace, read,
      ai: async (component, input, format) => {
        const output = await billedAiCall(scope, { operation: `engine2_${component}`, key: `engine2:${run.id}:${component}`, reference: run.id }, () => understandMessage(`${instruction(component)}\nOUTPUT FORMAT: JSON فقط مطابق لهذه البنية، كل الحقول مطلوبة:\n${JSON.stringify(format)}`, JSON.stringify(input)), r => r.usage);
        if (component === 'approve') {
          // Filled by the pure validator immediately afterward; do not trust an AI approval boolean.
          const { validateApproval } = await import('@/core/engine2/pipeline');
          approved = validateApproval(output.raw, (obj(input)['information'] as Information[])).approved;
        }
        return output.raw;
      },
      fetch: async ids => {
        if (!ids.length) return [];
        const cards = must(await db.from('guidance_cards_v2').select('id,customer_trigger,reply_text,condition_ids').in('id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system)) ?? [];
        const conditionIds = [...new Set(cards.flatMap(x => x.condition_ids))];
        const conditions = conditionIds.length ? must(await db.from('reply_conditions').select('id,category,label').in('id', conditionIds).eq('workspace_id', run.workspace_id).eq('system', run.system)) ?? [] : [];
        if (conditions.length !== conditionIds.length) throw new Error('أحد ضوابط الرد المرتبطة بالبطاقات غير متاح');
        return cards.map(x => ({ id: x.id, customer_trigger: x.customer_trigger, reply_text: x.reply_text, conditions: x.condition_ids.flatMap(id => conditions.filter(c => c.id === id)) }));
      }, execute,
      write: async input => (await billedAiCall(scope, { operation: 'engine2_write', key: `engine2:${run.id}:write`, reference: run.id }, () => draftFinalReply(instruction('write'), JSON.stringify(input)), r => r.usage)).text,
    }, { message: run.message, context: run.context, style });
    must(await admin.from('engine2_runs').update({ status: 'done', final_reply: result.finalReply }).eq('id', run.id));
    return { runId: run.id, status: 'done' as const };
  } catch (e) {
    const message = e instanceof Error ? e.message : 'تعذر تشغيل المحرك';
    await admin.from('engine2_runs').update({ status: 'failed', error: message }).eq('id', run.id);
    return { runId: run.id, status: 'failed' as const, error: message };
  }
}

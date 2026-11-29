import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/integrations/supabase/types';
import { AI_COMPONENTS, APPROVAL_ID_RULE, ENGINE2_STAGES, ENGINE2_VERSION } from '@/core/engine2/architecture';
import { runPipeline, type ActionDecision, type Execution, type ObjectData } from '@/core/engine2/pipeline';
import { pickItems } from '@/core/engine2/indexing';
import { billedAiCall } from './billing.server';
import { abortable, isSupersededRun, SupersededRunError, SUPERSEDED_RUN_REASON } from '@/core/concurrency/queue';
import { isSuperseded } from '@/core/response/stale';
import { understandMessage, draftFinalReply } from '@/core/ai/lovable.server';
import { executeRecordAction } from './record-actions.server';
import { withConversationLease } from './lease.server';
import type { ConversationLease } from './lease.server';
import { assertEngineCurrent } from './reply-engine-selection.server';
import { EngineChangedError } from '@/core/engine2/selection';
import { attemptKey, ReplyAttemptsExhausted } from '@/core/engine2/recovery';
import { parseAttachments } from '@/core/media';
import { ownerMediaText, verifyEngine2Media, parseEngine2Reply, keepSendable, productImages, type ProductImage } from '@/core/engine2/media';
import { prepareEngine2Media } from './engine2-media.server';
import { EXTRACTION_RULES } from '@/core/engine2/classification';
import { ACTIVE_ORDER_STATUSES, CLOSED_ORDER_STATUSES } from '@/core/orders/lifecycle';
import { NOMINATION_RULE } from '@/core/engine2/nomination';
import { EXECUTION_FACTS_RULE } from '@/core/engine2/execution';
import { ACTION_NAMES } from '@/core/engine2/decision-normalization';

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
export async function executeEngine2(db: DB, admin: DB, run: Run, allowActions: boolean, options: { lease?: ConversationLease; signal?: AbortSignal } = {}) {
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
      await assertEngineCurrent(db, scope, 'engine2', run.engine_revision);
      const out = await work();
      must(await admin.from('engine2_steps').update({ status: 'done', outputs: json(out), duration_ms: Date.now() - start }).eq('id', row.id));
      return out;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'تعذرت العملية';
      await admin.from('engine2_steps').update({ status: 'failed', error: message, duration_ms: Date.now() - start }).eq('id', row.id);
      throw e;
    }
  };
  // Consecutive messages: before every paid AI call, stop if a newer customer message arrived (any server instance).
  const checkpoint = async () => {
    if (options.signal?.aborted) throw new SupersededRunError();
    if (!run.message_id || !run.conversation_id) return;
    const [own, latest] = await Promise.all([
      admin.from('messages').select('created_at').eq('id', run.message_id).eq('conversation_id', run.conversation_id).eq('workspace_id', run.workspace_id).eq('system', run.system).maybeSingle(),
      admin.from('messages').select('id,created_at').eq('conversation_id', run.conversation_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1),
    ]);
    must(own); must(latest);
    if (isSuperseded(own.data?.created_at ?? null, run.message_id, latest.data?.[0] ?? null)) throw new SupersededRunError();
  };
  try {
    // Custody: the run's message must be a stored message of this very conversation and scope, else nothing runs on it.
    if (run.message_id && run.conversation_id) {
      const bound = must(await admin.from('messages').select('id').eq('id', run.message_id).eq('conversation_id', run.conversation_id).eq('workspace_id', run.workspace_id).eq('system', run.system).maybeSingle());
      if (!bound) throw new Error('رسالة هذا التشغيل لا تنتمي لمحادثته؛ لم يبدأ التنفيذ');
    }
    const inputMedia = parseAttachments(run.attachments);
    const contextMedia = parseAttachments(run.context_attachments);
    verifyEngine2Media([...inputMedia, ...contextMedia], run.workspace_id, run.system, false);
    const understandInput = async (atts: typeof inputMedia) => {
      if (!atts.length) return [];
      // Inbound understanding is already persisted by ingestion; don't pay to describe it again.
      const unresolved = atts.filter(a => !a.understood?.trim());
      const resolved = unresolved.length ? await prepareEngine2Media(db, admin, scope, unresolved, false) : [];
      return atts.map(a => resolved.find(r => r.path === a.path) ?? a);
    };
    const [attachments, contextAttachments] = inputMedia.length || contextMedia.length
      ? await trace(1, 'understand_media', { attachments: inputMedia, context_attachments: contextMedia }, () => Promise.all([understandInput(inputMedia), understandInput(contextMedia)]))
      : [[], []];
    must(await admin.from('engine2_runs').update({ attachments: json(attachments), context_attachments: json(contextAttachments) }).eq('id', run.id));
    const [prompts, settings] = await Promise.all([
      db.from('engine2_prompts').select('component,prompt,attachments,updated_at').eq('workspace_id', run.workspace_id).eq('system', run.system),
      db.from('system_settings').select('ai_tone,ai_language,ai_instructions').eq('workspace_id', run.workspace_id).eq('system', run.system).maybeSingle(),
    ]);
    const saved = must(prompts) ?? [];
    const style = must(settings);
    const classificationConditions = await trace(1, 'classification_conditions', {}, () => pages((from, to) => db.from('reply_conditions').select('id,category,label,criterion,attachments').eq('workspace_id', run.workspace_id).eq('system', run.system).in('category', ['customer', 'conversation']).order('id').range(from, to)));
    const instruction = (key: string) => {
      const prompt = saved.find(x => x.component === key);
      return ownerMediaText(prompt?.prompt ?? AI_COMPONENTS.find(x => x.key === key)?.prompt ?? '', parseAttachments(prompt?.attachments));
    };
    let selectedItems: { id: string; name: string }[] = [];
    let decisionNumber = 0;
    let eligibleImages: ProductImage[] = [];
    const read = async (key: string, aiTable: ObjectData): Promise<ObjectData> => {
      if (key === 'product_records') {
        const all = await pages((from, to) => db.from('catalog_items').select('id,name').eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').order('id').range(from, to));
        const product = obj(aiTable['product_order'])['المنتج'];
        selectedItems = pickItems(all, typeof product === 'string' ? product : '', conv?.item_id ?? null);
        const ids = selectedItems.map(x => x.id);
        const [products, variants, knowledge, order] = await Promise.all([
          ids.length ? db.from('catalog_items').select('id,name,summary,description,price,currency,attributes,image_urls,image_url').in('id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active') : null,
          ids.length ? pages((from, to) => db.from('item_variants').select('id,item_id,name,option_type,price,stock,notes,attributes,image_url').in('item_id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').order('id').range(from, to)) : [],
          ids.length ? pages((from, to) => db.from('item_knowledge').select('item_id,kind,title,body').in('item_id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system).order('id').range(from, to)) : [],
          conv?.customer_id && conv.order_id ? db.from('orders').select('*,order_items(*)').eq('id', conv.order_id).eq('customer_id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_active', true).maybeSingle() : null,
        ]);
        const productRows = products ? must(products) ?? [] : [];
        eligibleImages = productImages(run.workspace_id, productRows, variants);
        return { products: productRows.map(p => ({ ...p, المتغيرات: variants.filter(v => v.item_id === p.id), معلومات_المنتج: knowledge.filter(k => k.item_id === p.id), الصور: eligibleImages.filter(i => i.product_id === p.id) })), eligible_product_attachments: eligibleImages, order: order ? must(order) : null };
      }
      if (key === 'customer_records') {
        const conversation = conv ? { id: conv.id, status: conv.status, auto_reply_paused: conv.auto_reply_paused, order_draft: conv.order_draft } : null;
        if (!conv?.customer_id) return { conversation, customer: null, records: [], latest_active_order: null, latest_closed_order: null, interactions: [], reason: 'لا يوجد عميل موثوق مرتبط بهذه المعاينة' };
        const customer = must(await db.from('customers').select('*').eq('id', conv.customer_id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('status', 'active').maybeSingle());
        if (!customer) return { conversation, customer: null, records: [], latest_active_order: null, latest_closed_order: null, interactions: [] };
        const orderQuery = (statuses: readonly Database['public']['Enums']['order_status'][]) => db.from('orders').select('*,order_items(*)').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_test', conv.is_test).eq('is_active', true).in('status', [...statuses]).order('created_at', { ascending: false }).order('id').limit(1).maybeSingle();
        const [records, interactions] = await Promise.all([
          run.system === 'ecommerce'
            ? Promise.all([orderQuery(ACTIVE_ORDER_STATUSES), orderQuery(CLOSED_ORDER_STATUSES)]).then(rows => rows.flatMap(r => { const value = must(r); return value ? [value] : []; }))
            : pages((from, to) => db.from('bookings').select('*').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_active', true).order('created_at', { ascending: false }).order('id').range(from, to)),
          db.from('conversations').select('id,status,last_message_at,channel').eq('customer_id', customer.id).eq('workspace_id', run.workspace_id).eq('system', run.system).eq('is_test', conv.is_test).order('last_message_at', { ascending: false }).limit(30),
        ]);
        return { conversation, customer, records, ...(run.system === 'ecommerce' ? { latest_active_order: records.find(r => ACTIVE_ORDER_STATUSES.some(s => s === r.status)) ?? null, latest_closed_order: records.find(r => CLOSED_ORDER_STATUSES.some(s => s === r.status)) ?? null } : {}), interactions: must(interactions) };
      }
      throw new Error('قراءة غير معروفة');
    };
    const execute = async (d: ActionDecision, _finalTable: ObjectData): Promise<Execution> => {
      const suffix = ++decisionNumber;
      const action = d.action || (d.decision === 'تصعيد لموظف بشري' ? 'escalate' : '');
      const needsAction = !!action || ['بدء إجراء', 'استكمال إجراء قائم'].includes(d.decision);
      const base = { executed_decision: d.decision, executed_action: 'لا يوجد', resulting_data: {}, confirmed: false, failure_reason: '', next_step: 'تمرير' };
      const validation = await trace(10, `validate_action_${suffix}`, { decision: d, action, inputs: d.inputs, allowActions }, async () => {
        if (!needsAction) return '';
        if (!allowActions || !conv) return 'المعاينة لا تنفذ إجراءات؛ اختر محادثة واسمح بالتنفيذ صراحة';
        if (!action) return 'لم يحدد إجراء قابل للتنفيذ';
        if (d.missing_data.length) return `بيانات ناقصة: ${d.missing_data.join('، ')}`;
        if (!ACTION_NAMES.some(a => a === action)) return 'الإجراء غير مدعوم';
        return '';
      });
      if (!needsAction) return trace(10, `verify_result_${suffix}`, { decision: d, validation }, async () => ({ ...base, execution_status: 'نجح', execution_result: 'تم التحقق من القرار وتمرير المعلومات دون تنفيذ إجراء', confirmed: true }));
      if (validation || !conv) return { ...base, execution_status: 'متوقف', execution_result: 'لم يتم تنفيذ الإجراء', failure_reason: validation, next_step: 'استكمال' };
      const perform = async (lease: ConversationLease) => {
        if (!(await lease.confirm())) throw new Error('تعذر تأكيد حجز المحادثة قبل الإجراء');
        await checkpoint();
        await assertEngineCurrent(db, scope, 'engine2', run.engine_revision);
        const currentConv = must(await db.from('conversations').select('*').eq('id', conv.id).eq('workspace_id', scope.workspace_id).eq('system', scope.system).single());
        if (!currentConv || currentConv.customer_id !== conv.customer_id || currentConv.is_test !== conv.is_test) throw new Error('تغير ارتباط المحادثة قبل التنفيذ');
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
        const result = await executeRecordAction(db, currentConv, d, selectedItems.length === 1 ? selectedItems[0]?.id ?? null : currentConv.item_id);
        return { ...result, executed_action: result.executed_action === 'لا يوجد' ? 'لا يوجد' : action };
      };
      const result = await trace(10, `perform_action_${suffix}`, { action, inputs: d.inputs }, () => options.lease ? perform(options.lease) : withConversationLease(conv.id, perform));
      return trace(10, `verify_result_${suffix}`, result, async () => result);
    };
    const result = await runPipeline({ trace, read,
      index: async () => (await pages((from, to) => db.from('guidance_cards_v2').select('id,customer_trigger,catalog_items(id,name)').eq('workspace_id', run.workspace_id).eq('system', run.system).order('id').range(from, to))).map(x => ({ id: x.id, name: x.customer_trigger, ...(x.catalog_items ? { product: { id: x.catalog_items.id, name: x.catalog_items.name } } : {}) })),
      ai: async (component, input, format, attempt = 1) => {
        const stage = ENGINE2_STAGES.find(s => s.components.some(c => c.key === component))?.n;
        if (!stage) throw new Error('مكوّن AI غير معروف');
        const mediaRule = 'الصوت والصورة والنص مصادر لفهم المحتوى بحسب مصدرها؛ فهم وسائط العميل ادعاء وليس حقيقة مسجلة. لا تخمّن محتوى مرفق غير مفهوم. المعيار criterion مع attachments هو مقياس تحقق الضابط: اربط status بدليل محدد من الحالة، وإلا unknown. اقرأ action_text وaction_attachments للبطاقات المعتمدة عند اتخاذ القرار، ولا تدّع التنفيذ قبل نجاحه.';
        const prompt = `${instruction(component)}\n${saved.some(x => x.component === component) ? EXTRACTION_RULES[component] ?? '' : ''}\n${component === 'nominate' && saved.some(x => x.component === component) ? NOMINATION_RULE : ''}\n${component === 'approve' ? APPROVAL_ID_RULE : ''}\n${mediaRule}\nOUTPUT FORMAT: JSON فقط مطابق لهذه البنية، كل الحقول مطلوبة:\n${JSON.stringify(format)}`;
        const output = await trace(stage, attemptKey(`ai_${component}`, attempt), { prompt, input, format, prompt_source: saved.some(x => x.component === component) ? 'saved' : 'default' }, async () => { await checkpoint(); return billedAiCall(scope, { operation: `engine2_${component}`, key: `engine2:${run.id}:${attemptKey(component, attempt)}`, reference: run.id }, () => abortable(options.signal, () => understandMessage(prompt, JSON.stringify(input), options.signal)), r => r.usage); });
        // Approval validation and exception isolation belong to Stage 8 in runPipeline.
        return output.raw;
      },
      fetch: async ids => {
        if (!ids.length) return [];
        const cards = must(await db.from('guidance_cards_v2').select('id,customer_trigger,reply_text,action_text,trigger_attachments,reply_attachments,action_attachments,condition_ids,item_id,catalog_items(id,name)').in('id', ids).eq('workspace_id', run.workspace_id).eq('system', run.system)) ?? [];
        const conditionIds = [...new Set(cards.flatMap(x => x.condition_ids))];
        const conditions = conditionIds.length ? must(await db.from('reply_conditions').select('id,category,label,criterion,attachments').in('id', conditionIds).eq('workspace_id', run.workspace_id).eq('system', run.system)) ?? [] : [];
        if (conditions.length !== conditionIds.length) throw new Error('أحد ضوابط الرد المرتبطة بالبطاقات غير متاح');
        return cards.map(x => ({ id: x.id, customer_trigger: x.customer_trigger, reply_text: x.reply_text, action_text: x.action_text ?? '', trigger_attachments: parseAttachments(x.trigger_attachments), reply_attachments: parseAttachments(x.reply_attachments), action_attachments: parseAttachments(x.action_attachments), product: x.catalog_items ? { id: x.catalog_items.id, name: x.catalog_items.name } : null, conditions: x.condition_ids.flatMap(id => conditions.filter(c => c.id === id).map(c => ({ ...c, attachments: parseAttachments(c.attachments) }))) }));
      }, execute,
      compose: async (text, approved) => {
        const reply = parseEngine2Reply(text, approved, run.workspace_id, run.system, eligibleImages);
        const attachments = await keepSendable(reply.attachments, async path => { const f = await admin.storage.from('chat-media').createSignedUrl(path, 60); return !f.error && !!f.data?.signedUrl; });
        // Broken files are dropped one by one; the reply fails only when nothing valid remains.
        if (!reply.text && !attachments.length) throw new Error('مرفقات الرد غير موجودة ولا يوجد نص بديل');
        return { text: reply.text, attachments };
      },
      retryable: e => !(e instanceof EngineChangedError) && !isSupersededRun(e),
      write: async (input, attempt = 1) => {
        const prompt = `${instruction('write')}\nصور المنتج: product_reply_attachments هي صور المنتج النشط ومتغيراته (product وvariant يحددان صاحب كل صورة). اختر منها فقط عندما يطلب العميل صور المنتج أو متغير محدد، والصور الخاصة بالمتغير المطلوب فقط إن حدده. لا تكتب أبداً روابط أو مسارات أو وسوم صور أو Markdown داخل text؛ الصور تُرسل كمرفقات فعلية عبر attachment_paths فقط.\nكوّن الرد بالنص وبالصور أو التسجيلات المناسبة من reply_attachments للبطاقات المعتمدة أو من product_reply_attachments. لا ترسل مرفقات السؤال أو الإجراء أو المعيار ولا صور العميل. استخدم understood لفهم الوسائط دون تغيير الملفات. لا تعد بإرسال مرفق غير مختار. \n${EXECUTION_FACTS_RULE}\nأخرج JSON فقط: {"text":"الرد، ويمكن تركه فارغًا لرد بالمرفقات فقط","attachment_paths":["المسارات المختارة حرفيًا من reply_attachments أو product_reply_attachments"]}.`;
        input = { ...(input as object), product_reply_attachments: eligibleImages };
        return (await trace(11, attemptKey('ai_write', attempt), { prompt, input, prompt_source: saved.some(x => x.component === 'write') ? 'saved' : 'default' }, async () => { await checkpoint(); return billedAiCall(scope, { operation: 'engine2_write', key: `engine2:${run.id}:${attemptKey('write', attempt)}`, reference: run.id }, () => abortable(options.signal, () => draftFinalReply(prompt, JSON.stringify(input), options.signal)), r => r.usage); })).text;
      },
    }, { system: run.system, message: run.message, context: run.context, attachments, context_attachments: contextAttachments, style, classification_conditions: classificationConditions.map(c => ({ ...c, attachments: parseAttachments(c.attachments) })) });
    const reply = result.reply;
    if (!reply) throw new Error('الرد النهائي فارغ');
    await trace(11, 'persist_reply', { text: reply.text, attachments: reply.attachments }, async () => {
      const savedReply = must(await admin.from('engine2_runs').update({ status: 'done', final_reply: reply.text, final_attachments: json(reply.attachments) }).eq('id', run.id).select('id,status,final_reply,final_attachments').single());
      if (!savedReply || savedReply.final_reply !== reply.text || JSON.stringify(parseAttachments(savedReply.final_attachments).map(a => a.path)) !== JSON.stringify(reply.attachments.map(a => a.path))) throw new Error('تعذر تأكيد حفظ الرد ومرفقاته');
      return savedReply;
    });
    return { runId: run.id, status: 'done' as const, finalReply: reply.text, attachments: reply.attachments, execution: result.execution };
  } catch (e) {
    if (e instanceof EngineChangedError) throw e;
    if (isSupersededRun(e)) {
      await admin.from('engine2_runs').update({ status: 'failed', error: SUPERSEDED_RUN_REASON }).eq('id', run.id);
      throw new SupersededRunError();
    }
    const message = e instanceof Error ? e.message : 'تعذر تشغيل المحرك';
    await admin.from('engine2_runs').update({ status: 'failed', error: message }).eq('id', run.id);
    const failure = e instanceof ReplyAttemptsExhausted ? { kind: e.kind, notes: e.notes } : null;
    return { runId: run.id, status: 'failed' as const, error: message, failure };
  }
}

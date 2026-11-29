import { describe, expect, it, vi } from 'vitest';
import { EXTRACTORS } from './architecture';
import { runPipeline, validateApproval, validateCandidates, type PipelineDeps, type Information, type Execution, type ActionDecision } from './pipeline';

const info: Information = { id: 'card', customer_trigger: 'شحن', reply_text: 'قيمة الشحن من البطاقة', conditions: [{ id: 'condition', category: 'order', label: 'الطلب داخل القاهرة' }] };
const decision: ActionDecision = { decision: 'الرد بالمعلومات', purpose: 'إجابة', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: 'رد' };
const succeeded: Execution = { executed_decision: decision.decision, execution_status: 'نجح', executed_action: 'لا يوجد', execution_result: 'تمرير', resulting_data: {}, confirmed: true, failure_reason: '', next_step: 'تمرير' };
function fixture(decisions = [decision]) {
  const starts: { stage: number; component: string }[] = [];
  let extractionActive = 0, extractionPeak = 0, readActive = 0, readPeak = 0;
  const writer = vi.fn(async (_input: unknown, _attempt?: number) => 'الرد النهائي');
  const execute = vi.fn(async () => succeeded);
  const ai = vi.fn(async (component: string, _input: unknown, _format: unknown) => {
    const extractor = EXTRACTORS.find(c => c.key === component);
    if (extractor) {
      extractionPeak = Math.max(extractionPeak, ++extractionActive);
      await Promise.resolve();
      extractionActive--;
      return Object.fromEntries(extractor.outputs.map(key => [key, key === 'نوع العميل' || key === 'حالة المحادثة' ? 'غير محدد' : `مستخرج: ${key}`]));
    }
    if (component === 'nominate') return { candidates: [{ id: 'card', reason: 'متعلق بالشحن' }] };
    if (component === 'approve') return { evaluations: [{ id: 'card', reason: 'منطبق', conditions: [{ id: 'condition', status: 'matched', reason: 'من السجلات' }] }] };
    return { summary: 'القرار', decisions };
  });
  const read = vi.fn(async (component: string) => {
    readPeak = Math.max(readPeak, ++readActive);
    await Promise.resolve();
    readActive--;
    return { facts: component };
  });
  const fetch = vi.fn(async () => [info]);
  const deps: PipelineDeps = { trace: async (stage, component, _inputs, work) => { starts.push({ stage, component }); return work(); }, ai, read, index: async () => [{ id: 'card', name: 'شحن' }], fetch, execute, write: writer };
  return { deps, starts, ai, read, fetch, execute, writer, peaks: () => ({ extractionPeak, readPeak }) };
}
const input = { message: 'ما قيمة الشحن؟', context: 'محادثة', style: { tone: 'مصري' } };
describe('independent eleven-stage architecture', () => {
  it('preserves all seven AI groups, both code reads and source through the final table without duplicate axes', async () => {
    const f = fixture();
    const r = await runPipeline(f.deps, input);
    expect(r.finalTable).toEqual({
      ai_table: Object.fromEntries(EXTRACTORS.map(c => [c.key, Object.fromEntries(c.outputs.map(k => [k, k === 'نوع العميل' || k === 'حالة المحادثة' ? 'غير محدد' : `مستخرج: ${k}`]))])),
      code_table: { product_records: {facts:'product_records'}, customer_records: {facts:'customer_records'} },
      source: { message: input.message, context: input.context, attachments: [], context_attachments: [] },
    });
    for (const key of ['nominate','approve','decide']) expect(f.ai.mock.calls.find(c => c[0] === key)?.[1]).toMatchObject({ finalTable:expect.objectContaining({ ai_table:r.finalTable.ai_table, code_table:r.finalTable.code_table }) });
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({finalTable:expect.objectContaining({ ai_table:r.finalTable.ai_table, code_table:r.finalTable.code_table })}));
    expect(f.starts.some(s => s.component === 'related_index')).toBe(false);
  });
  it('strips every index field except name and id before nomination', async () => {
    const f = fixture();
    f.deps.index = async () => [{id:'card',name:'شحن',condition_ids:['condition'],reply_text:'private value'}];
    await runPipeline(f.deps, input);
    const call = f.ai.mock.calls.find(c => c[0] === 'nominate');
    expect(call?.[1]).toMatchObject({index:[{id:'card',name:'شحن'}]});
    const value = call?.[1] as {index:unknown[]};
    expect(value.index).toEqual([{id:'card',name:'شحن'}]);
  });
  it('executes stages 1–11 in order and passes the confirmed execution to the writer', async () => {
    const f = fixture();
    const result = await runPipeline(f.deps, input);
    expect(f.starts.filter(x => x.component === 'stage').map(x => x.stage)).toEqual([1,2,3,4,5,6,7,8,9,10,11]);
    expect(result.finalReply).toBe('الرد النهائي');
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ approved: [expect.objectContaining({ id: info.id, reply_text: info.reply_text })], execution: expect.objectContaining({ results: [succeeded] }) }));
  });
  it('runs exactly seven independent AI extractors concurrently', async () => {
    const f = fixture(); await runPipeline(f.deps, input);
    expect(f.starts.filter(x => x.stage === 1 && x.component !== 'stage').map(x => x.component)).toEqual(['customer','topic','product_order','information','objections','actions','conversation']);
    expect(f.peaks().extractionPeak).toBe(7);
  });
  it('runs exactly two database reads concurrently without related_index', async () => {
    const f = fixture(); await runPipeline(f.deps, input);
    expect(f.read.mock.calls.map(c => c[0])).toEqual(['product_records','customer_records']);
    expect(f.peaks().readPeak).toBe(2);
  });
  it('nominates from names only, then fetches only nominated identifiers', async () => {
    const f = fixture(); await runPipeline(f.deps, input);
    const nominateCall = f.ai.mock.calls.find(c => c[0] === 'nominate');
    expect(nominateCall?.[1]).toMatchObject({ index: [{ id: 'card', name: 'شحن' }] });
    expect(JSON.stringify(nominateCall?.[1])).not.toContain('reply_text');
    expect(f.fetch).toHaveBeenCalledWith(['card']);
    expect(f.deps.read).toHaveBeenCalledTimes(2);
  });
  it('passes current request extraction to nomination with product scope separate from the trigger', async () => {
    const f = fixture();
    f.deps.index = async () => [{ id: 'card', name: 'صور الشنطة', product: { id: 'bag', name: 'شنطة باسوورد' } }];
    const r = await runPipeline(f.deps, { ...input, message: 'أنا أريد صورًا' });
    expect(f.ai.mock.calls.find(c => c[0] === 'nominate')?.[1]).toMatchObject({
      customer_request: { message: 'أنا أريد صورًا', information: r.finalTable.ai_table['information'], topic: r.finalTable.ai_table['topic'] },
      index: [{ id: 'card', name: 'صور الشنطة', product: { id: 'bag', name: 'شنطة باسوورد' } }],
    });
  });
  it.each(['unknown', 'not_matched'])('asks for clarification with no action when sorting rejects every candidate as %s', async status => {
    const f = fixture([{ ...decision, decision: 'بدء إجراء', action: 'create_order' }]);
    const ai = f.deps.ai;
    f.deps.ai = async (component, value, format, attempt) => component === 'approve'
      ? { evaluations: [{ id: 'card', reason: 'لم يتحقق الشرط', conditions: [{ id: 'condition', status, reason: 'غير منطبق' }] }] }
      : ai(component, value, format, attempt);
    const r = await runPipeline(f.deps, input);
    expect(r.decision.decisions).toHaveLength(1);
    expect(r.decision.decisions[0]).toMatchObject({ decision: 'طلب توضيح', action: '', inputs: {} });
    expect(f.execute).toHaveBeenCalledWith(r.decision.decisions[0], r.finalTable);
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ approved: [], decision: r.decision }));
  });
  it('keeps the normal decision for a card accepted by sorting', async () => {
    const f = fixture();
    const r = await runPipeline(f.deps, input);
    expect(r.approval.approved).toEqual([info]);
    expect(r.decision.decisions).toEqual([decision]);
  });
  it('does not force clarification when one candidate survives sorting', async () => {
    const f = fixture();
    const rejected: Information = { ...info, id: 'rejected', conditions: [{ id: 'other-condition', category: 'order', label: 'شرط غير مطابق' }] };
    f.deps.index = async () => [{ id: 'card', name: 'شحن' }, { id: 'rejected', name: 'شحن آخر' }];
    f.fetch.mockResolvedValue([info, rejected]);
    const ai = f.deps.ai;
    f.deps.ai = async (component, value, format, attempt) => component === 'nominate'
      ? { candidates: [{ id: 'card', reason: 'شحن' }, { id: 'rejected', reason: 'شحن' }] }
      : ai(component, value, format, attempt);
    const r = await runPipeline(f.deps, input);
    expect(r.approval.approved).toEqual([info]);
    expect(r.decision.decisions).toEqual([decision]);
  });
  it('does not change a record-based existing-order inquiry when no guidance was nominated', async () => {
    const f = fixture();
    const ai = f.deps.ai;
    f.deps.ai = async (component, value, format, attempt) => component === 'nominate' ? { candidates: [] } : ai(component, value, format, attempt);
    f.fetch.mockResolvedValue([]);
    f.deps.read = async component => component === 'customer_records' ? { latest_active_order: { id: 'order', status: 'shipped' } } : {};
    const r = await runPipeline(f.deps, { ...input, message: 'الطلب اللي عملته وصل لفين؟' });
    expect(r.decision.decisions).toEqual([decision]);
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ finalTable: expect.objectContaining({ code_table: { product_records: {}, customer_records: { latest_active_order: { id: 'order', status: 'shipped' } } } }) }));
  });
  it('stops later decisions after the first unsuccessful execution', async () => {
    const f = fixture([decision, decision, decision]);
    const stopped = { ...succeeded, execution_status: 'متوقف', confirmed: false, failure_reason: 'بيانات ناقصة' };
    f.execute.mockResolvedValueOnce(succeeded).mockResolvedValueOnce(stopped);
    const r = await runPipeline(f.deps, input);
    expect(f.execute).toHaveBeenCalledTimes(2);
    expect(r.execution.status).toBe('جزئي');
    expect(r.execution.skipped).toEqual([decision]);
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ execution: expect.objectContaining({ results: [succeeded, stopped] }) }));
  });
  it('keeps the other extractors and still replies when one extractor fails', async () => {
    const f = fixture(); const ai = f.deps.ai;
    f.deps.ai = async (c, v, fmt, a) => { if (c === 'objections') throw new Error('extractor failed'); return ai(c, v, fmt, a); };
    const r = await runPipeline(f.deps, input);
    expect(r.finalTable.ai_table['topic']).toEqual(expect.objectContaining({ 'النية': 'مستخرج: النية' }));
    expect(Object.values(r.finalTable.ai_table['objections'] as object).every(v => v === 'غير محدد')).toBe(true);
    expect((r.finalTable as { extraction_issues?: { extractor: string; reason: string }[] }).extraction_issues).toEqual([expect.objectContaining({ extractor: 'objections', status: 'failed', reason: 'extractor failed' })]);
    expect(f.writer).toHaveBeenCalled();
  });
  it('a real technical failure of every extractor is never turned into a fake success', async () => {
    const f = fixture(); f.ai.mockRejectedValue(new Error('provider down'));
    await expect(runPipeline(f.deps, input)).rejects.toThrow('provider down');
    expect(f.read).not.toHaveBeenCalled(); expect(f.writer).not.toHaveBeenCalled();
  });
  it('an engine stop during extraction stops immediately', async () => {
    const f = fixture(); const ai = f.deps.ai;
    f.deps.ai = async (c, v, fmt, a) => { if (c === 'topic') throw new Error('engine stopped'); return ai(c, v, fmt, a); };
    f.deps.retryable = e => !(e instanceof Error && e.message === 'engine stopped');
    await expect(runPipeline(f.deps, input)).rejects.toThrow('engine stopped');
    expect(f.writer).not.toHaveBeenCalled();
  });
  it('retries an extractor once on invalid JSON, then succeeds', async () => {
    const f = fixture(); const ai = f.deps.ai; let n = 0;
    f.deps.ai = async (c, v, fmt, a) => { if (c === 'topic' && ++n === 1) throw new Error('رد غير صالح من مزود الذكاء الاصطناعي'); return ai(c, v, fmt, a); };
    const r = await runPipeline(f.deps, input);
    expect(n).toBe(2); expect((r.finalTable as { extraction_issues?: unknown }).extraction_issues).toBeUndefined();
  });
  it('after a failed retry the extractor is marked failed but the engine continues', async () => {
    const f = fixture(); const ai = f.deps.ai; let n = 0;
    f.deps.ai = async (c, v, fmt, a) => { if (c === 'topic') { n++; return 'not json' as never; } return ai(c, v, fmt, a); };
    const r = await runPipeline(f.deps, input);
    expect(n).toBe(2); expect(r.finalReply).toBe('الرد النهائي');
  });
  it('normalizes key spacing and separators before validation', async () => {
    const f = fixture(); const ai = f.deps.ai;
    f.deps.ai = async (c, v, fmt, a) => c === 'customer' ? { ' بيانات العميل ': 'أحمد', 'نوع العميل': 'تاجر , موزع', 'حالة العميل النفسية': null, 'قرار العميل': '' } : ai(c, v, fmt, a);
    const r = await runPipeline(f.deps, { ...input, classification_conditions: [{ id: 'c', category: 'customer', label: 'تاجر' }] });
    expect(r.finalTable.ai_table['customer']).toEqual({ 'بيانات العميل': 'أحمد', 'نوع العميل': 'تاجر', 'حالة العميل النفسية': 'غير محدد', 'قرار العميل': 'غير محدد' });
  });
  it('does not pass a missing nominated card into approval', async () => {
    const f = fixture(); f.fetch.mockResolvedValue([]);
    await expect(runPipeline(f.deps, input)).rejects.toThrow();
    expect(f.ai.mock.calls.map(x => x[0])).not.toContain('approve');
  });
  it.each(['failure', 'malformed'])('continues through stages 9–11 with no approved cards after approval %s', async mode => {
    const f = fixture();
    const ai = f.deps.ai;
    f.deps.ai = async (component, value, format) => {
      if (component === 'approve') {
        if (mode === 'failure') throw new Error('approval failed');
        return { evaluations: [{ id: 'product-id', conditions: 'broken' }] };
      }
      return ai(component, value, format);
    };
    const result = await runPipeline(f.deps, input);
    expect(result.approval).toEqual({ evaluations: [], approved: [] });
    expect(f.starts.filter(x => x.component === 'stage').map(x => x.stage)).toEqual([1,2,3,4,5,6,7,8,9,10,11]);
    expect(f.ai.mock.calls.find(c => c[0] === 'decide')?.[1]).toMatchObject({ approved: [] });
    expect(f.execute).toHaveBeenCalledWith(expect.objectContaining({ decision: 'طلب توضيح', action: '' }), result.finalTable);
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ approved: [] }));
    expect(result.finalReply).toBe('الرد النهائي');
  });
  it('does not bypass the outer stage guard when approval is stopped', async () => {
    const f = fixture();
    const trace = f.deps.trace;
    f.deps.trace = async (stage, component, value, work) => {
      if (stage === 8 && component === 'stage') throw new Error('engine stopped');
      return trace(stage, component, value, work);
    };
    await expect(runPipeline(f.deps, input)).rejects.toThrow('engine stopped');
    expect(f.writer).not.toHaveBeenCalled();
  });
  it('still checks the next stage guard after recovering an approval exception', async () => {
    const f = fixture();
    const trace = f.deps.trace;
    f.deps.trace = async (stage, component, value, work) => {
      if (stage === 8 && component === 'approve') throw new Error('approval unavailable');
      if (stage === 9 && component === 'stage') throw new Error('engine revision changed');
      return trace(stage, component, value, work);
    };
    f.deps.retryable = e => !(e instanceof Error && e.message === 'engine revision changed');
    await expect(runPipeline(f.deps, input)).rejects.toThrow('engine revision changed');
    expect(f.execute).not.toHaveBeenCalled();
    expect(f.writer).not.toHaveBeenCalled();
  });
});
describe('information nomination and approval', () => {
  it('drops product or invented ids instead of treating them as cards', () => expect(validateCandidates({ candidates: [{ id: 'product-1', reason: 'x' }, { id: 'card', reason: 'y' }] }, [{ id: 'card' }]).map(c => c.id)).toEqual(['card']));
  it('accepts an empty nomination', () => expect(validateCandidates({ candidates: [] }, [{ id: 'card' }])).toEqual([]));
  it('deduplicates nominated ids', () => expect(validateCandidates({ candidates: [{ id: 'card', reason: 'a' }, { id: 'card', reason: 'b' }] }, [{ id: 'card' }])).toHaveLength(1));
  it('approves only after all linked conditions match', () => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status: 'matched', reason: '' }] }] }, [info]).approved).toEqual([info]));
  it.each(['unknown', 'not_matched'])('does not approve a %s condition', status => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status, reason: '' }] }] }, [info]).approved).toEqual([]));
  it('safely excludes missing condition evaluations', () => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [] }] }, [info]).approved).toEqual([]));
  it('safely excludes invented condition evaluations', () => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'fake', status: 'matched', reason: '' }] }] }, [info]).approved).toEqual([]));
  it.each([null, {}, { evaluations: 'broken' }, { evaluations: [null] }, { evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status: 'invalid', reason: '' }] }] }])('returns no approvals for malformed data: %j', raw => {
    expect(() => validateApproval(raw, [info])).not.toThrow();
    expect(validateApproval(raw, [info])).toEqual({ evaluations: [], approved: [] });
  });
  const evaluation = (id: string, ids = ['condition']) => ({ id, reason: 'دليل', conditions: ids.map(id => ({ id, status: 'matched', reason: 'من السجلات' })) });
  const other: Information = { ...info, id: 'other-card', conditions: [{ id: 'other-condition', category: 'order', label: 'شرط آخر' }] };
  it('rejects an external card id even if the condition ids match exactly', () => {
    const result = validateApproval({ evaluations: [evaluation('product-id')] }, [other, info]);
    expect(result.evaluations).toEqual([]);
    expect(result.approved).toEqual([]);
  });
  it('auto-approves a nominated card that has no conditions, even without an AI answer', () => {
    const free: Information = { ...info, id: 'free', conditions: [] };
    expect(validateApproval(null, [free, info]).approved).toEqual([free]);
  });
  it('never repairs the only card id from an external customer id', () => {
    expect(validateApproval({ evaluations: [evaluation('customer-id')] }, [info]).evaluations).toEqual([]);
    expect(validateApproval({ evaluations: [evaluation('customer-id', ['fake'])] }, [info]).approved).toEqual([]);
  });
  it('preserves direct matches before considering recoverable ids', () => {
    const result = validateApproval({ evaluations: [evaluation('external'), evaluation('card')] }, [info, other]);
    expect(result.evaluations).toEqual([evaluation('card')]);
    expect(result.approved).toEqual([info]);
  });
  it('does not reassign a direct match with the wrong conditions to another card', () => {
    expect(validateApproval({ evaluations: [evaluation('other-card')] }, [info, other]).approved).toEqual([]);
  });
  it('rejects ambiguous condition matches rather than guessing a card', () => {
    expect(validateApproval({ evaluations: [evaluation('external')] }, [info, { ...info, id: 'same-conditions' }]).approved).toEqual([]);
  });
  it('excludes duplicate card evaluations while retaining an independently valid card', () => {
    expect(validateApproval({ evaluations: [evaluation('card'), evaluation('card'), evaluation('other-card', ['other-condition'])] }, [info, other]).approved).toEqual([other]);
  });
  it('retains valid cards when another evaluation is malformed', () => {
    expect(validateApproval({ evaluations: [evaluation('card'), { id: 'other-card', conditions: null }] }, [info, other]).approved).toEqual([info]);
  });
  it('requires every distinct linked condition to be matched', () => {
    const multi = { ...info, conditions: [...info.conditions, ...other.conditions] };
    expect(validateApproval({ evaluations: [evaluation('card')] }, [multi]).approved).toEqual([]);
    expect(validateApproval({ evaluations: [evaluation('card', ['condition', 'condition'])] }, [multi]).approved).toEqual([]);
    for (const status of ['unknown', 'not_matched']) {
      const ev = evaluation('card', ['condition', 'other-condition']);
      const last = ev.conditions[1];
      if (last) last.status = status;
      expect(validateApproval({ evaluations: [ev] }, [multi]).approved).toEqual([]);
    }
    expect(validateApproval({ evaluations: [evaluation('card', ['other-condition', 'condition'])] }, [multi]).approved).toEqual([multi]);
  });
  it('approves a card without conditions regardless of the AI evaluation', () => {
    expect(validateApproval({ evaluations: [evaluation('card', [])] }, [{ ...info, conditions: [] }]).approved).toEqual([{ ...info, conditions: [] }]);
  });
  it('retries from the decision stage with an error notice, then succeeds', async () => {
    const f = fixture();
    let calls = 0;
    f.deps.compose = async (text) => { if (++calls === 1) throw new Error('الرد اختار مرفقًا غير معتمد للإرسال'); return { text, attachments: [] }; };
    const r = await runPipeline(f.deps, input);
    const decides = f.ai.mock.calls.filter(c => c[0] === 'decide');
    expect(decides).toHaveLength(2);
    expect(decides[1]?.[1]).toHaveProperty('retry');
    expect(r.attempts[0]?.kind).toBe('missing_info');
  });
  it('gives up after two attempts and reports the error kind', async () => {
    const f = fixture();
    f.deps.compose = async () => { throw new Error('timeout'); };
    await expect(runPipeline(f.deps, input)).rejects.toMatchObject({ kind: 'other' });
    expect(f.ai.mock.calls.filter(c => c[0] === 'decide')).toHaveLength(2);
  });
  it('never repeats an action that already ran; only rewrites the reply', async () => {
    const f = fixture();
    f.execute.mockResolvedValue({ ...succeeded, executed_action: 'create_order' });
    let calls = 0;
    f.deps.compose = async (text) => { if (++calls === 1) throw new Error('x'); return { text, attachments: [] }; };
    await runPipeline(f.deps, input);
    expect(f.execute).toHaveBeenCalledTimes(1);
    expect(f.writer).toHaveBeenCalledTimes(2);
  });
});

it('stage 8 sends only cards that have their own conditions to AI and auto-approves the rest', () => {
  const free: Information = { id: 'free', customer_trigger: 'س', reply_text: 'ر', conditions: [] };
  const r = validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status: 'not_matched', reason: '' }] }] }, [free, info]);
  expect(r.approved).toEqual([free]);
});


describe('governed decision and execution boundaries', () => {
  it('normalizes بدأ إجراء without any decision retry or invented inputs', async () => {
    const f = fixture([{ ...decision, decision: 'بدأ إجراء' as ActionDecision['decision'], action: 'create_order', inputs: { quantity: 2 } }]);
    f.execute.mockResolvedValue({ ...succeeded, executed_action: 'create_order', resulting_data: { order: { id: 'saved', reference: 'REF', subtotal: 600, shipping_amount: 50, total: 650 } } });
    const r = await runPipeline(f.deps, input);
    expect(r.decision.decisions[0]).toMatchObject({ decision: 'بدء إجراء', action: 'create_order', inputs: { quantity: 2 } });
    expect(f.ai.mock.calls.filter(c => c[0] === 'decide')).toHaveLength(1);
    expect(f.execute).toHaveBeenCalledTimes(1);
  });
  it('does not discard an unknown decision that accompanies an action, and executes nothing', async () => {
    const f = fixture([{ ...decision, decision: 'بدء إجراء', action: 'create_order' }, { ...decision, decision: 'قرار مجهول' as ActionDecision['decision'] }]);
    await expect(runPipeline(f.deps, input)).rejects.toThrow();
    expect(f.execute).not.toHaveBeenCalled();
  });
  it('isolates an unknown decision in a reply-only plan without a paid retry, and reports it', async () => {
    const f = fixture([decision, { ...decision, decision: 'قرار مجهول' as ActionDecision['decision'] }]);
    const r = await runPipeline(f.deps, input);
    expect(f.ai.mock.calls.filter(c => c[0] === 'decide')).toHaveLength(1);
    expect(r.decision.decisions.map(d => d.decision)).toEqual(['الرد بالمعلومات']);
    expect((r.decision as { issues?: { kind: string }[] }).issues).toEqual([expect.objectContaining({ index: 1, kind: 'isolated' })]);
    expect(f.execute).toHaveBeenCalledTimes(1);
  });
  it('accepts a decision whose wording-only fields are absent', async () => {
    const f = fixture([{ decision: 'رد بالمعلومات' } as unknown as ActionDecision]);
    const r = await runPipeline(f.deps, input);
    expect(r.decision.decisions[0]).toMatchObject({ decision: 'الرد بالمعلومات', action: '', missing_data: [], inputs: {} });
    expect(f.ai.mock.calls.filter(c => c[0] === 'decide')).toHaveLength(1);
  });
  it('a stopped order (missing mandatory detail) reaches the writer as not completed, never as a created order', async () => {
    const f = fixture([{ ...decision, decision: 'بدء إجراء', action: 'create_order', missing_data: ['رقم الهاتف'] }]);
    f.execute.mockResolvedValue({ ...succeeded, executed_action: 'لا يوجد', execution_status: 'متوقف', confirmed: false, failure_reason: 'بيانات ناقصة: رقم الهاتف', next_step: 'استكمال' });
    await runPipeline(f.deps, input);
    const sent = f.writer.mock.calls[0]?.[0] as { execution_facts: { order_created: boolean; confirmed_order: unknown; confirmed_actions: unknown[]; not_completed: { failure_reason: string }[] } };
    expect(sent.execution_facts).toMatchObject({ order_created: false, confirmed_order: null, confirmed_actions: [] });
    expect(sent.execution_facts.not_completed[0]?.failure_reason).toContain('رقم الهاتف');
  });
  it('confirms an order to the writer only from the saved order record', async () => {
    const order = { id: 'o1', reference: 'ORD-1', subtotal: 200, shipping_amount: 50, total: 250 };
    const f = fixture([{ ...decision, decision: 'بدء إجراء', action: 'create_order' }]);
    f.execute.mockResolvedValue({ ...succeeded, executed_action: 'create_order', resulting_data: { order } });
    await runPipeline(f.deps, input);
    const sent = f.writer.mock.calls[0]?.[0] as { execution_facts: unknown };
    expect(sent.execution_facts).toMatchObject({ order_created: true, confirmed_order: { reference: 'ORD-1', total: 250 }, not_completed: [], not_started: [] });
  });
  it('lists decisions that never ran after a failed action as not started', async () => {
    const f = fixture([{ ...decision, decision: 'بدء إجراء', action: 'create_order' }, { ...decision, decision: 'تأكيد معلومة أو اتفاق' }]);
    f.execute.mockRejectedValue(new Error('db down'));
    await runPipeline(f.deps, input);
    const sent = f.writer.mock.calls[0]?.[0] as { execution_facts: { order_created: boolean; not_started: unknown[]; not_completed: unknown[] } };
    expect(sent.execution_facts).toMatchObject({ order_created: false, not_started: [{ decision: 'تأكيد معلومة أو اتفاق', action: '' }] });
    expect(sent.execution_facts.not_completed).toHaveLength(1);
  });
  it('sends the conversation once and without file paths to every AI stage', async () => {
    const photo = { kind: 'image' as const, path: 'ws/conv/p.jpg', mime: 'image/jpeg', understood: 'صورة شنطة حمراء' };
    const context = JSON.stringify([{ id: 'm1', direction: 'inbound', body: 'عايز دي', attachments: [photo] }, { id: 'm2', direction: 'outbound', body: 'تمام', attachments: [] }]);
    const f = fixture();
    await runPipeline(f.deps, { ...input, context, context_attachments: [photo] });
    for (const call of f.ai.mock.calls) {
      const text = JSON.stringify(call[1]);
      expect(text).not.toContain(photo.path);
      expect(text.match(/صورة شنطة حمراء/g)).toHaveLength(1);
      expect(text.match(/عايز دي/g)).toHaveLength(1);
    }
    const written = JSON.stringify(f.writer.mock.calls[0]?.[0]);
    expect(written.match(/عايز دي/g)).toHaveLength(1);
    expect(written).not.toContain(photo.path);
  });
  it('retries an unreadable nomination once instead of failing the whole reply', async () => {
    const f = fixture();
    const base = f.ai.getMockImplementation()!;
    let calls = 0;
    f.ai.mockImplementation(async (component, i, fmt) => component === 'nominate' && ++calls === 1 ? { answer: 'card' } : base(component, i, fmt));
    const r = await runPipeline(f.deps, input);
    expect(calls).toBe(2);
    expect(r.approval.approved.map(c => c.id)).toEqual(['card']);
  });
  it('a claimed success without a persisted order is a failed execution receipt', async () => {
    const f = fixture([{ ...decision, action: 'create_order' }]);
    f.execute.mockResolvedValue({ ...succeeded, executed_action: 'create_order', resulting_data: {} });
    const r = await runPipeline(f.deps, input);
    expect(r.execution.results[0]).toMatchObject({ execution_status: 'فشل', confirmed: false, resulting_data: {} });
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ execution: expect.objectContaining({ status: 'فشل' }) }));
  });
  it('does not replay an action after an exception followed by a writer retry', async () => {
    const f = fixture([{ ...decision, action: 'create_order' }]);
    f.execute.mockRejectedValue(new Error('connection lost after write'));
    f.writer.mockRejectedValueOnce(new Error('writer unavailable'));
    const r = await runPipeline(f.deps, input);
    expect(f.execute).toHaveBeenCalledTimes(1);
    expect(f.writer).toHaveBeenCalledTimes(2);
    expect(r.execution.status).toBe('فشل');
  });
  it('a cancellation inside optional approval still stops the pipeline', async () => {
    const f = fixture(); const ai = f.deps.ai;
    f.deps.ai = async (c, v, fmt, a) => { if (c === 'approve') throw new Error('cancelled'); return ai(c, v, fmt, a); };
    f.deps.retryable = e => !(e instanceof Error && e.message === 'cancelled');
    await expect(runPipeline(f.deps, input)).rejects.toThrow('cancelled');
    expect(f.execute).not.toHaveBeenCalled();
  });
});
describe('tolerant form, exact identity in nomination and approval', () => {
  const index = [{ id: 'A1b2-CARD', name: 'أنا أريد سعرًا' }, { id: 'card-2', name: 'الشحن' }, { id: 'card-3', name: 'الشحن' }];
  it('accepts an id with surrounding spaces, quotes or different letter case', () => expect(validateCandidates({ candidates: [{ id: ' "a1b2-card" ', reason: 'x' }] }, index)).toEqual([{ id: 'A1b2-CARD', reason: 'x' }]));
  it('accepts the whole trigger name with hamza/spacing differences when one card owns it', () => expect(validateCandidates({ candidates: [{ id: 'انا  اريد سعرا', reason: 'x' }] }, index).map(c => c.id)).toEqual(['A1b2-CARD']));
  it('drops a trigger name shared by two cards and any partial id or name', () => expect(validateCandidates({ candidates: [{ id: 'الشحن', reason: 'x' }, { id: 'A1b2', reason: 'x' }, { id: 'سعر', reason: 'x' }] }, index)).toEqual([]));
  it('keeps the valid candidate when another entry is malformed or lacks a reason', () => expect(validateCandidates({ candidates: [null, { reason: 'no id' }, 42, { id: 'card-2' }] }, index)).toEqual([{ id: 'card-2', reason: expect.any(String) }]));
  it('treats a missing candidates list as unreadable, not as an empty nomination', () => expect(() => validateCandidates({ result: 'none' }, index)).toThrow());
  it('reads condition status regardless of case and spacing, and still rejects unknown statuses', () => {
    const ok = validateApproval({ evaluations: [{ id: ' CARD ', conditions: [{ id: 'condition', status: ' Matched ' }] }] }, [info]);
    expect(ok.approved.map(c => c.id)).toEqual(['card']);
    expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status: 'probably', reason: '' }] }] }, [info]).approved).toEqual([]);
  });
});


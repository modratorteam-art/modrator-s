import { describe, expect, it, vi } from 'vitest';
import { EXTRACTORS } from './architecture';
import { runPipeline, validateApproval, validateCandidates, type PipelineDeps, type Information, type Execution, type ActionDecision } from './pipeline';

const info: Information = { id: 'card', customer_trigger: 'شحن', reply_text: 'قيمة الشحن من البطاقة', conditions: [{ id: 'condition', category: 'order', label: 'الطلب داخل القاهرة' }] };
const decision: ActionDecision = { decision: 'الرد بالمعلومات', purpose: 'إجابة', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: 'رد' };
const succeeded: Execution = { executed_decision: decision.decision, execution_status: 'نجح', executed_action: 'لا يوجد', execution_result: 'تمرير', resulting_data: {}, confirmed: true, failure_reason: '', next_step: 'تمرير' };
function fixture(decisions = [decision]) {
  const starts: { stage: number; component: string }[] = [];
  let extractionActive = 0, extractionPeak = 0, readActive = 0, readPeak = 0;
  const writer = vi.fn(async () => 'الرد النهائي');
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
    for (const key of ['nominate','approve','decide']) expect(f.ai.mock.calls.find(c => c[0] === key)?.[1]).toMatchObject({ finalTable:r.finalTable });
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({finalTable:r.finalTable}));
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
    expect(f.writer).toHaveBeenCalledWith(expect.objectContaining({ approved: [info], execution: expect.objectContaining({ results: [succeeded] }) }));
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
  it('never reads records or writes a reply after an extractor fails', async () => {
    const f = fixture(); f.ai.mockRejectedValueOnce(new Error('extractor failed'));
    await expect(runPipeline(f.deps, input)).rejects.toThrow('extractor failed');
    expect(f.read).not.toHaveBeenCalled(); expect(f.writer).not.toHaveBeenCalled();
  });
  it('does not pass a missing nominated card into approval', async () => {
    const f = fixture(); f.fetch.mockResolvedValue([]);
    await expect(runPipeline(f.deps, input)).rejects.toThrow();
    expect(f.ai.mock.calls.map(x => x[0])).not.toContain('approve');
  });
});
describe('information nomination and approval', () => {
  it('rejects invented information ids', () => expect(() => validateCandidates({ candidates: [{ id: 'other', reason: 'x' }] }, [{ id: 'card' }])).toThrow());
  it('deduplicates nominated ids', () => expect(validateCandidates({ candidates: [{ id: 'card', reason: 'a' }, { id: 'card', reason: 'b' }] }, [{ id: 'card' }])).toHaveLength(1));
  it('approves only after all linked conditions match', () => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status: 'matched', reason: '' }] }] }, [info]).approved).toEqual([info]));
  it.each(['unknown', 'not_matched'])('does not approve a %s condition', status => expect(validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'condition', status, reason: '' }] }] }, [info]).approved).toEqual([]));
  it('rejects missing condition evaluations', () => expect(() => validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [] }] }, [info])).toThrow());
  it('rejects invented condition evaluations', () => expect(() => validateApproval({ evaluations: [{ id: 'card', reason: '', conditions: [{ id: 'fake', status: 'matched', reason: '' }] }] }, [info])).toThrow());
});
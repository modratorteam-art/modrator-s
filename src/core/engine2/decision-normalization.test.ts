import { describe, expect, it } from 'vitest';
import { DECISIONS } from './architecture';
import { normalizeDecision, normalizeDecisionOutput } from './decision-normalization';
import { decisionSchema } from './pipeline';

describe('meaning-preserving decision normalization', () => {
  it.each(DECISIONS)('preserves the registered decision %s', decision => expect(normalizeDecision(decision)).toBe(decision));
  it.each(['بدأ إجراء', 'بدء اجراء', '  بدء   إِجراء  ', 'البدء في إجراء'])('normalizes %s to بدء إجراء', value => expect(normalizeDecision(value)).toBe('بدء إجراء'));
  it.each(['الموافقة', 'الرد', 'تنفيذ إجراء', 'بدء إجراء ثم إلغاء طلب', 'بدء', 'تأكيد الطلب', null])('does not infer a decision from %s', value => expect(normalizeDecision(value)).toBeNull());
  it('leaves exact identifiers and customer facts untouched', () => {
    const entry = { decision: 'بدأ إجراء', purpose: '', action: 'create_order', inputs: { item_id: ' UUID ', phone: '01012345678' }, conditions: [], missing_data: [], expected_result: '' };
    const r = normalizeDecisionOutput({ summary: '', decisions: [entry] });
    expect(decisionSchema.parse(r.value).decisions[0]?.inputs).toEqual(entry.inputs);
    expect(r.issues).toEqual([{ index: 0, kind: 'corrected', reason: expect.any(String) }]);
  });
  it('reports an influential unknown element rather than silently dropping it', () => {
    const r = normalizeDecisionOutput({ summary: '', decisions: [{ decision: 'الرد بالمعلومات' }, { decision: 'غير معروف' }] });
    expect(r.issues).toEqual([{ index: 1, kind: 'invalid', reason: expect.any(String) }]);
    expect(() => decisionSchema.parse(r.value)).toThrow();
  });
});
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
  it.each([
    ['رد بالمعلومات', 'الرد بالمعلومات'], ['start_action', 'بدء إجراء'], ['استيضاح', 'طلب توضيح'], ['استكمال النواقص', 'طلب معلومات ناقصة'],
    ['تخيير العميل', 'عرض اختيارات'], ['تحويل لموظف', 'تصعيد لموظف بشري'], ['تثبيت الاتفاق', 'تأكيد معلومة أو اتفاق'], ['معالجة اعتراض', 'التعامل مع اعتراض'],
  ])('maps the whole-phrase equivalent %s to %s', (value, expected) => expect(normalizeDecision(value)).toBe(expected));
  it.each(['متابعة إجراء', 'احتواء الشكوى', 'تأكيد البيانات', 'الإجابة', 'طلب', 'إجراء', 'إلغاء الطلب', 'cancel_order'])('never turns the loose wording %s into a decision', value => expect(normalizeDecision(value)).toBeNull());
  it('fills absent wording-only fields without touching execution fields', () => {
    const r = normalizeDecisionOutput({ decisions: [{ decision: 'الرد بالمعلومات', action: null, missing_data: 'لا يوجد' }] });
    expect(decisionSchema.parse(r.value)).toEqual({ summary: '', decisions: [{ decision: 'الرد بالمعلومات', purpose: '', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: '' }] });
  });
  it('keeps a missing-data item written as one string so the action still stops on it', () => {
    const r = normalizeDecisionOutput({ summary: '', decisions: [{ decision: 'بدء إجراء', action: ' Create_Order ', inputs: {}, missing_data: 'رقم الهاتف' }] });
    expect(decisionSchema.parse(r.value).decisions[0]).toMatchObject({ action: 'create_order', missing_data: ['رقم الهاتف'], inputs: {} });
  });
  it('does not repair an unknown action name into a similar one', () => {
    const r = normalizeDecisionOutput({ summary: '', decisions: [{ decision: 'بدء إجراء', action: 'create_orders', inputs: {} }] });
    expect(decisionSchema.parse(r.value).decisions[0]?.action).toBe('create_orders');
  });
  it('isolates and reports an unknown element only in a reply-only plan', () => {
    const r = normalizeDecisionOutput({ summary: '', decisions: [{ decision: 'الرد بالمعلومات' }, { decision: 'غير معروف', purpose: 'x' }] });
    expect(r.issues.filter(x => x.kind !== 'corrected')).toEqual([{ index: 1, kind: 'isolated', reason: expect.any(String) }]);
    expect(decisionSchema.parse(r.value).decisions.map(d => d.decision)).toEqual(['الرد بالمعلومات']);
  });
  it.each([
    ['an action elsewhere in the plan', [{ decision: 'بدء إجراء', action: 'create_order', inputs: { quantity: 2 } }, { decision: 'غير معروف' }]],
    ['its own action', [{ decision: 'الرد بالمعلومات' }, { decision: 'غير معروف', action: 'cancel_order' }]],
    ['its own missing data', [{ decision: 'الرد بالمعلومات' }, { decision: 'غير معروف', missing_data: ['العنوان'] }]],
    ['no valid decision left', [{ decision: 'غير معروف' }]],
    ['a malformed executable field', [{ decision: 'بدء إجراء', action: { name: 'create_order' } }]],
  ])('blocks the whole plan when the unknown element is tied to %s', (_name, decisions) => {
    const r = normalizeDecisionOutput({ summary: '', decisions });
    expect(r.issues.some(x => x.kind === 'invalid')).toBe(true);
    expect(r.issues.some(x => x.kind === 'isolated')).toBe(false);
    expect(() => decisionSchema.parse(r.value)).toThrow();
  });
});

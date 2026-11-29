import { describe, it, expect } from 'vitest';
import { normalizeClassification, validateClassification } from './classification';
const conditions = [{ id:'c1', category:'customer', label:'تاجر' }, { id:'c2', category:'conversation', label:'بداية محادثة' }, { id:'c3', category:'customer', label:'جملة' }, { id:'c4', category:'customer', label:'كاش' }];
describe('scoped condition classification', () => {
  it('allows customer type only from customer conditions; others become unknown, never fatal', () => {
    expect(validateClassification('customer', {'نوع العميل':'تاجر'}, conditions)).toEqual({'نوع العميل':'تاجر'});
    expect(validateClassification('customer', {'نوع العميل':'بداية محادثة'}, conditions)).toEqual({'نوع العميل':'غير محدد'});
    expect(normalizeClassification('customer', {'نوع العميل':'نوع حر'}, conditions).rejected).toEqual(['نوع حر']);
  });
  it('allows conversation classification only from its category', () => {
    expect(validateClassification('conversation', {'حالة المحادثة':'بداية محادثة'}, conditions)).toEqual({'حالة المحادثة':'بداية محادثة'});
    expect(validateClassification('conversation', {'حالة المحادثة':'تاجر'}, conditions)).toEqual({'حالة المحادثة':'غير محدد'});
  });
  it('preserves unknown when no condition is supported', () => expect(validateClassification('customer', {'نوع العميل':'غير محدد'}, [])).toEqual({'نوع العميل':'غير محدد'}));
  it.each(['جملة, كاش', 'جملة، كاش', 'جملة ، كاش', 'كاش، جملة، كاش'])('treats %s the same', v => {
    const r = normalizeClassification('customer', {'نوع العميل': v}, conditions).values['نوع العميل']!;
    expect(r.split('، ').sort()).toEqual(['جملة', 'كاش'].sort());
  });
  it('keeps approved values and isolates an unapproved one', () => {
    expect(normalizeClassification('customer', {'نوع العميل':'جملة, كاش, موزع'}, conditions)).toEqual({ values: {'نوع العميل':'جملة، كاش'}, rejected: ['موزع'] });
  });
});

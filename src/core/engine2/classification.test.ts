import { describe, it, expect } from 'vitest';
import { validateClassification } from './classification';
const conditions = [{ id:'c1', category:'customer', label:'تاجر' }, { id:'c2', category:'conversation', label:'بداية محادثة' }];
describe('scoped condition classification', () => {
  it('allows customer type only from customer conditions', () => {
    expect(validateClassification('customer', {'نوع العميل':'تاجر'}, conditions)).toEqual({'نوع العميل':'تاجر'});
    expect(() => validateClassification('customer', {'نوع العميل':'بداية محادثة'}, conditions)).toThrow();
    expect(() => validateClassification('customer', {'نوع العميل':'نوع حر'}, conditions)).toThrow();
  });
  it('allows conversation classification only from its category', () => {
    expect(validateClassification('conversation', {'حالة المحادثة':'بداية محادثة'}, conditions)).toEqual({'حالة المحادثة':'بداية محادثة'});
    expect(() => validateClassification('conversation', {'حالة المحادثة':'تاجر'}, conditions)).toThrow();
    expect(() => validateClassification('conversation', {'حالة المحادثة':'سعيد'}, conditions)).toThrow();
  });
  it('preserves unknown when no condition is supported', () => expect(validateClassification('customer', {'نوع العميل':'غير محدد'}, [])).toEqual({'نوع العميل':'غير محدد'}));
});
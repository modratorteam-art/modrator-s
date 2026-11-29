import { describe, it, expect } from 'vitest';
import { classifyFailure, ReplyAttemptsExhausted, attemptKey } from './recovery';
describe('recovery', () => {
  it('missing image is missing info', () => expect(classifyFailure('الرد اختار مرفقًا غير معتمد للإرسال').kind).toBe('missing_info'));
  it('a deleted reply file belongs in unanswered', () => expect(classifyFailure('مرفق الرد غير موجود: photo.jpg').kind).toBe('missing_info'));
  it('an empty final reply belongs in unanswered', () => expect(classifyFailure('الرد النهائي فارغ').kind).toBe('missing_info'));
  it('a missing card belongs in unanswered', () => expect(classifyFailure('بطاقة مرشحة لم تعد متاحة').kind).toBe('missing_info'));
  it('unknown errors are other problems', () => expect(classifyFailure('timeout').kind).toBe('other'));
  it('alert kind follows the last failure', () => {
    const e = new ReplyAttemptsExhausted([{ attempt: 1, stage: 11, component: 'x', kind: 'other', code: 'a', reason: 'a' }, { attempt: 2, stage: 11, component: 'x', kind: 'missing_info', code: 'b', reason: 'b' }]);
    expect(e.kind).toBe('missing_info');
  });
  it('retry keys differ from the first attempt', () => expect(attemptKey('decide', 2)).not.toBe(attemptKey('decide', 1)));
});

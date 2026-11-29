import { describe, expect, it } from 'vitest';
import { compactSource } from './context';
import type { Attachment } from '@/core/media';

const photo: Attachment = { kind: 'image', path: 'ws/conv/photo.jpg', mime: 'image/jpeg', understood: 'الصورة تعرض موديل أحمر ومقاس ٤٢' };
describe('lossless context transport', () => {
  it('removes duplicated file envelopes while keeping every message and necessary image meaning', () => {
    const context = JSON.stringify([{ id: 'one', direction: 'inbound', body: 'عايز ده', attachments: [photo] }, { id: 'two', direction: 'outbound', body: 'المقاس متوفر', attachments: [photo] }]);
    const result = compactSource({ message: 'نفس اللون', context, attachments: [], context_attachments: [photo, photo] });
    const text = JSON.stringify(result);
    expect(text.match(/الصورة تعرض موديل أحمر ومقاس ٤٢/g)).toHaveLength(1);
    expect(text).toContain('عايز ده'); expect(text).toContain('المقاس متوفر'); expect(text).toContain('نفس اللون');
    expect(text).not.toContain(photo.path);
  });
  it('preserves a voice transcript including order details', () => {
    const audio: Attachment = { kind: 'audio', path: 'ws/conv/voice.mp3', mime: 'audio/mpeg', understood: 'اسمي الباز توفيق ورقمي 01012345678 وعايز اتنين' };
    expect(JSON.stringify(compactSource({ message: '', context: '', attachments: [audio], context_attachments: [] }))).toContain(audio.understood);
  });
  it('does not prune unknown free-text context or distinct images based on a guessed relevance', () => {
    const context = '[محتوى الصورة: عنوان التسليم القاهرة شارع النيل 10]';
    const result = compactSource({ message: 'عنوان الصورة', context, attachments: [photo, { ...photo, path: 'ws/conv/other.jpg' }], context_attachments: [] });
    expect(result.context).toBe(context);
    expect(result.attachments).toHaveLength(2);
    expect(result.attachments.every(a => 'understood' in a)).toBe(true);
  });
});
describe('routing projection for nomination and decision (stages 6 and 9)', () => {
  const store = (n: number): Attachment => ({ kind: 'image', path: `ws/catalog/p${n}.jpg`, mime: 'image/jpeg', understood: `وصف صورة المنتج رقم ${n}` });
  const customer: Attachment = { kind: 'image', path: 'ws/conv/receipt.jpg', mime: 'image/jpeg', understood: 'إيصال تحويل بمبلغ 500 جنيه' };
  const history = [
    { id: 'm1', direction: 'outbound', body: 'دي صور الموديلات', attachments: [store(1), store(2)] },
    { id: 'm2', direction: 'inbound', body: 'حولت الفلوس', attachments: [customer] },
    { id: 'm3', direction: 'outbound', body: 'ودي الألوان المتاحة', attachments: [store(3)] },
  ];
  const source = { message: 'عايز التالتة', context: JSON.stringify(history), attachments: [], context_attachments: history.flatMap(m => m.attachments) };
  it('keeps every message text, all customer media and the store\'s latest turn; older store pictures become a marker', () => {
    const result = compactSource(source, 'routing');
    const text = JSON.stringify(result);
    for (const m of history) expect(text).toContain(m.body);
    expect(text).toContain(customer.understood);
    expect(text).toContain('وصف صورة المنتج رقم 3');
    expect(text).not.toContain('وصف صورة المنتج رقم 1');
    expect(text).not.toContain('وصف صورة المنتج رقم 2');
    expect(JSON.parse(result.context)[0].attachments).toEqual([expect.objectContaining({ sent_by: 'store' }), expect.objectContaining({ sent_by: 'store' })]);
    expect(result.context_projection).toMatchObject({ lossless: false, store_media_briefed: 4 });
  });
  it('the default projection used by stages 1, 8 and 11 stays lossless', () => {
    const result = compactSource(source);
    for (const n of [1, 2, 3]) expect(JSON.stringify(result)).toContain(`وصف صورة المنتج رقم ${n}`);
    expect(result.context_projection.lossless).toBe(true);
  });
  it('never briefs a picture the customer sent or that the store re-sent in its latest turn', () => {
    const again = [...history.slice(0, 2), { id: 'm3', direction: 'outbound', body: 'تاني', attachments: [store(1)] }];
    const forwarded = [{ id: 'm0', direction: 'outbound', body: 'صورة', attachments: [customer] }, ...history];
    expect(JSON.stringify(compactSource({ ...source, context: JSON.stringify(again) }, 'routing'))).toContain('وصف صورة المنتج رقم 1');
    expect(JSON.stringify(compactSource({ ...source, context: JSON.stringify(forwarded) }, 'routing'))).toContain(customer.understood);
  });
  it('keeps the store turn right before an unanswered customer message, and leaves free-text context untouched', () => {
    const ending = [...history, { id: 'm4', direction: 'inbound', body: 'لسه مستني', attachments: [] }];
    expect(JSON.stringify(compactSource({ ...source, context: JSON.stringify(ending) }, 'routing'))).toContain('وصف صورة المنتج رقم 3');
    expect(compactSource({ ...source, context: 'نص حر [محتوى الصورة: عنوان]' }, 'routing').context).toBe('نص حر [محتوى الصورة: عنوان]');
  });
});


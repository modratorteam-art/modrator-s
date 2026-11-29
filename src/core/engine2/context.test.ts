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
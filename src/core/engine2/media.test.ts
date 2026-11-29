import { describe, expect, it } from 'vitest';
import { parseEngine2Reply } from './media';

describe('approved reply attachments', () => {
  it('never accepts an unapproved image path', () => {
    expect(parseEngine2Reply(JSON.stringify({ text: 'صورة', attachment_paths: ['missing.jpg'] }), [], 'ws', 'ecommerce').attachments).toEqual([]);
  });
});
import { productImages } from './media';
describe('product pictures for replies', () => {
  const imgs = productImages('ws', [{ id: 'p1', name: 'شنطة', image_urls: ['ws/catalog/a.png', 'https://x.com/old.jpg'], image_url: 'ws/catalog/a.png' }],
    [{ id: 'v1', item_id: 'p1', name: 'أسود', image_url: 'ws/catalog/b.webp' }, { id: 'v2', item_id: 'p9', name: 'آخر', image_url: 'ws/catalog/c.jpg' }]);
  it('tags each stored picture with its product or variant and skips external/duplicate/foreign ones', () => {
    expect(imgs).toEqual([
      { kind: 'image', path: 'ws/catalog/a.png', mime: 'image/png', product_id: 'p1', product: 'شنطة' },
      { kind: 'image', path: 'ws/catalog/b.webp', mime: 'image/webp', product_id: 'p1', product: 'شنطة', variant_id: 'v1', variant: 'أسود' },
    ]);
  });
  it('lets the reply send a selected product picture as a real attachment', () => {
    const r = parseEngine2Reply(JSON.stringify({ text: 'دي صور اللون الأسود', attachment_paths: ['ws/catalog/b.webp'] }), [], 'ws', 'ecommerce', imgs);
    expect(r.attachments.map(a => a.path)).toEqual(['ws/catalog/b.webp']);
  });
  it('rejects a picture from another workspace', () => {
    expect(parseEngine2Reply(JSON.stringify({ text: 'x', attachment_paths: ['other/catalog/z.png'] }), [], 'ws', 'ecommerce', [{ kind: 'image', path: 'other/catalog/z.png', mime: 'image/png' }]).attachments).toEqual([]);
  });
});

import { keepSendable, describeAttachments } from './media';
describe('product picture recovery', () => {
  const imgs = [
    { kind: 'image' as const, path: 'ws/catalog/main.webp', mime: 'image/webp', product_id: 'p', product: 'P' },
    { kind: 'image' as const, path: 'ws/catalog/black.webp', mime: 'image/webp', product_id: 'p', product: 'P', variant_id: 'v', variant: 'أسود' },
  ];
  const pick = (paths: string[], text = '') => parseEngine2Reply(JSON.stringify({ text, attachment_paths: paths }), [], 'ws', 'ecommerce', imgs);
  it('replaces a stale path with the approved main catalog picture', () => {
    expect(pick(['ws/catalog/old-deleted.webp']).attachments.map(a => a.path)).toEqual(['ws/catalog/main.webp']);
  });
  it('rejects external and other-workspace paths without substituting', () => {
    expect(() => pick(['https://evil.example/x.png', 'other/catalog/main.webp'])).toThrow('الرد النهائي فارغ');
    expect(pick(['other/catalog/main.webp'], 'تفضل').attachments).toEqual([]);
  });
  it('recognises a picture by its file name only', () => {
    expect(pick(['black.webp']).attachments.map(a => a.path)).toEqual(['ws/catalog/black.webp']);
  });
  it('drops broken files while healthy ones still send', async () => {
    const ok = await keepSendable(imgs, async p => p.endsWith('main.webp'));
    expect(ok.map(a => a.path)).toEqual(['ws/catalog/main.webp']);
  });
  it('does not stall the reply when a valid alternative exists', () => {
    const r = pick(['ws/catalog/black.webp', 'ws/catalog/gone.webp']);
    expect(r.attachments.map(a => a.path)).toEqual(['ws/catalog/black.webp']);
    expect(r.dropped).toEqual(['ws/catalog/gone.webp']);
  });
  it('hides raw paths of earlier attachments from the writer', () => {
    expect(describeAttachments([{ kind: 'image', path: 'ws/x.png', mime: 'image/png', understood: 'حذاء' }])).toEqual([{ kind: 'image', mime: 'image/png', understood: 'حذاء' }]);
  });
});
import { sanitizeReplyText, MAX_AUTO_REPLY_IMAGES } from './media';
describe('reply text sanitizing and picture cap', () => {
  it('removes markdown images, catalog paths and image links but keeps the message', () => {
    const t = sanitizeReplyText('أهلاً بك ![صورة](ws/catalog/a.png)\nالسعر 200 جنيه ws/catalog/b.webp شوف https://x.com/p.jpg\nموقعنا https://shop.com/about');
    expect(t).toBe('أهلاً بك\nالسعر 200 جنيه شوف\nموقعنا https://shop.com/about');
  });
  it('sends at most 4 pictures in their chosen order', () => {
    const imgs = Array.from({ length: 6 }, (_, i) => ({ kind: 'image' as const, path: `ws/catalog/${i}.png`, mime: 'image/png' }));
    const r = parseEngine2Reply(JSON.stringify({ text: 'الصور', attachment_paths: imgs.map(i => i.path).reverse() }), [], 'ws', 'ecommerce', imgs);
    expect(MAX_AUTO_REPLY_IMAGES).toBe(4);
    expect(r.attachments.map(a => a.path)).toEqual(['ws/catalog/5.png', 'ws/catalog/4.png', 'ws/catalog/3.png', 'ws/catalog/2.png']);
  });
});

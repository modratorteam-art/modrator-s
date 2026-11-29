import { describe, expect, it } from 'vitest';
import { parseEngine2Reply } from './media';

describe('approved reply attachments', () => {
  it('never accepts an unapproved image path', () => {
    expect(() => parseEngine2Reply(JSON.stringify({ text: 'صورة', attachment_paths: ['missing.jpg'] }), [], 'ws', 'ecommerce')).toThrow('مرفقًا غير معتمد');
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
    expect(() => parseEngine2Reply(JSON.stringify({ text: 'x', attachment_paths: ['other/catalog/z.png'] }), [], 'ws', 'ecommerce', [{ kind: 'image', path: 'other/catalog/z.png', mime: 'image/png' }])).toThrow('مرفقًا غير معتمد');
  });
});

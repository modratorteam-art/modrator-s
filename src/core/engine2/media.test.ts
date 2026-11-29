import { describe, expect, it } from 'vitest';
import { parseEngine2Reply } from './media';

describe('approved reply attachments', () => {
  it('never accepts an unapproved image path', () => {
    expect(() => parseEngine2Reply(JSON.stringify({ text: 'صورة', attachment_paths: ['missing.jpg'] }), [], 'ws', 'ecommerce')).toThrow('مرفقًا غير معتمد');
  });
});
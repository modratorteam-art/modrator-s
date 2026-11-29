import { describe, expect, it } from 'vitest';
import { customerRequest, informationIndexSchema } from './nomination';

describe('current customer request and independent product scope', () => {
  it('keeps photo and price triggers distinct for the same product without leaking reply values or conditions', () => {
    const product = { id: 'bag', name: 'شنطة باسوورد' };
    expect(informationIndexSchema.parse([
      { id: 'photos', name: 'أنا أريد صورًا', product, reply_text: 'صور خاصة', conditions: ['c'] },
      { id: 'price', name: 'أنا أريد سعرًا', product, price: 220 },
    ])).toEqual([
      { id: 'photos', name: 'أنا أريد صورًا', product },
      { id: 'price', name: 'أنا أريد سعرًا', product },
    ]);
  });
  it.each([
    ['أنا أريد صورًا', 'صور المنتج'],
    ['أنا أريد سعرًا', 'سعر المنتج'],
    ['عايز صور وسعر الشنطة', 'صور المنتج وسعره'],
    ['هل يمكنني إجراء عملية شراء؟', 'بدء شراء'],
    ['جملة', 'نوع الشراء'],
  ])('passes the current request %s with its extracted need, without manufacturing needs from product records', (message, need) => {
    const information = { الاستفسار: message, 'المعلومة المطلوبة': need };
    const topic = { النية: 'استفسار العميل' };
    const actions = { 'الإجراء المطلوب': 'غير محدد' };
    expect(customerRequest({
      source: { message, context: 'طلب صور قديم انتهى', attachments: [] },
      ai_table: { information, topic, actions, product_order: { المنتج: 'شنطة باسوورد' } },
      code_table: { product_records: { price: 220, image: 'photo.jpg' } },
    })).toEqual({ message, context: 'طلب صور قديم انتهى', attachments: [], information, topic, actions });
  });
  it('handles a failed information extractor without substituting product data as a request', () => {
    expect(customerRequest({ source: { message: 'جملة' }, ai_table: {}, code_table: { price: 220 } }).information).toEqual({});
  });
});
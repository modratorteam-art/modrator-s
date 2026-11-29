import { describe, it, expect } from 'vitest';
import { orderFacts, enforceOrderDecision } from './order-readiness';
import { orderUnitPrice } from '@/core/orders/pricing';

const table = (po: Record<string, string>, customer: Record<string, unknown> | null = null, active: unknown = null) => ({
  ai_table: { product_order: po, topic: { 'النية': 'طلب شراء المنتج' } },
  code_table: { customer_records: { customer, latest_active_order: active } },
});
const full = { 'اسم المستلم': 'الباز توفيق', 'رقم الهاتف': '01002774518', 'المحافظة': 'الدقهلية', 'العنوان التفصيلي': 'أجا، برج النور', 'الكمية': '1' };
const ask = (missing: string[], decision = 'طلب معلومات ناقصة') => ({ summary: '', decisions: [{ decision, purpose: '', action: '', inputs: {}, conditions: [], missing_data: missing, expected_result: '' }] }) as never;

describe('order readiness', () => {
  it('captures name, phone, governorate and address given across messages', () => {
    const f = orderFacts(table(full));
    expect(f.slots).toMatchObject({ recipient_name: 'الباز توفيق', phone: '01002774518', governorate: 'الدقهلية', quantity: 1 });
    expect(f.complete).toBe(true);
  });
  it('turns a stale "send your data" request into create_order once everything is given', () => {
    const r = enforceOrderDecision(ask(['الاسم', 'رقم الهاتف', 'العنوان']), orderFacts(table(full)), 'ecommerce');
    expect(r.decisions).toHaveLength(1);
    expect(r.decisions[0]).toMatchObject({ action: 'create_order', missing_data: [] });
    expect(r.decisions[0]!.inputs).toMatchObject({ recipient_name: 'الباز توفيق', phone: '01002774518' });
  });
  it('also converts a clarification that only asks for given order data', () => {
    const r = enforceOrderDecision(ask(['رقم الهاتف'], 'طلب توضيح'), orderFacts(table(full)), 'ecommerce');
    expect(r.decisions[0]!.action).toBe('create_order');
  });
  it('fills missing details from the customer record', () => {
    const f = orderFacts(table({ 'الكمية': '2' }, { name: 'الباز توفيق', phone: '01002774518', governorate: 'الدقهلية', address: 'أجا، برج النور' }));
    expect(f.complete).toBe(true);
  });
  it('ignores placeholder channel names', () => {
    const f = orderFacts(table({ ...full, 'اسم المستلم': '' }, { name: 'عميل Messenger' }));
    expect(f.missing).toEqual(['recipient_name']);
  });
  it('keeps asking only for the one truly missing detail', () => {
    const f = orderFacts(table({ ...full, 'رقم الهاتف': 'غير محدد' }));
    const r = enforceOrderDecision(ask(['الاسم', 'رقم الهاتف']), f, 'ecommerce');
    expect(r.decisions[0]).toMatchObject({ action: '', missing_data: ['رقم الهاتف'] });
  });
  it('never creates a second order while one is open', () => {
    const r = enforceOrderDecision(ask(['الاسم']), orderFacts(table(full, null, { id: 'o1' })), 'ecommerce');
    expect(r.decisions[0]!.action).toBe('');
  });
  it('does not create an order without order intent', () => {
    const t = table(full); t.ai_table.topic['النية'] = 'استفسار عن المقاس';
    expect(enforceOrderDecision(ask(['الاسم']), orderFacts(t), 'ecommerce').decisions[0]!.action).toBe('');
  });
});

describe('order unit price', () => {
  it('reads the variant price when the base price is empty', () => {
    expect(orderUnitPrice(null, [{ id: 'v', name: 'قطاعي', price: 250 }], null)).toMatchObject({ kind: 'priced', price: 250 });
  });
  it('asks which option when several exist and none was named', () => {
    expect(orderUnitPrice(null, [{ id: 'a', name: 'قطاعي', price: 250 }, { id: 'b', name: 'جملة', price: 200 }], null).kind).toBe('ask');
  });
  it('uses the option the customer named', () => {
    expect(orderUnitPrice(null, [{ id: 'a', name: 'قطاعي', price: 250 }, { id: 'b', name: 'جملة', price: 200 }], 'جملة')).toMatchObject({ price: 200 });
  });
  it('never prices an order with no price at all', () => {
    expect(orderUnitPrice(null, [], null).kind).toBe('none');
  });
});

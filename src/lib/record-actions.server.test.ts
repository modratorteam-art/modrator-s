import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { ActionDecision } from '@/core/engine2/pipeline';
import { executeRecordAction } from './record-actions.server';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('@/integrations/supabase/client.server', () => ({ get supabaseAdmin() { return state.db; } }));
vi.mock('./api-connect.server', () => ({ notifyExternal: vi.fn() }));
type Row = Record<string, unknown>;
const scope = { workspace_id: 'ws', system: 'ecommerce' };
const inputs = { recipient_name: 'الباز توفيق', phone: '01012345678', governorate: 'القاهرة', shipping_address: 'شارع النيل عمارة 10', quantity: 2 };
const plan: ActionDecision = { decision: 'بدء إجراء', action: 'create_order', purpose: 'طلب', inputs, conditions: [], missing_data: [], expected_result: 'حفظ الطلب' };
function fixture() {
  const tables: Record<string, Row[]> = {
    conversations: [{ id: 'conv', ...scope, customer_id: 'customer', order_id: null, is_test: true }],
    customers: [{ id: 'customer', ...scope, name: '', phone: null, address: null, governorate: null, status: 'active', is_test: true }],
    catalog_items: [{ id: 'item', ...scope, name: 'حقيبة', price: 300, currency: 'EGP', status: 'active' }],
    item_variants: [], shipping_rates: [{ ...scope, region: 'القاهرة', price: 50 }], system_settings: [], orders: [], order_items: [],
  };
  const failures = new Set<string>();
  let sequence = 0;
  const db = { from: (table: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    let operation = 'select', payload: Row = {}, limit = Infinity;
    const result = () => {
      if (failures.has(`${table}:${operation}`)) return { data: null, error: { message: `failed ${table}:${operation}` } };
      const source = tables[table] ??= [];
      let rows = source.filter(r => filters.every(f => f(r))).slice(0, limit);
      if (operation === 'insert') { rows = [{ id: `row-${++sequence}`, is_active: true, ...payload }]; source.push(...rows); }
      if (operation === 'update') rows.forEach(r => Object.assign(r, payload));
      if (operation === 'delete') tables[table] = source.filter(r => !rows.includes(r));
      return { data: rows, error: null };
    };
    const q = {
      select: () => q, order: () => q,
      limit: (n: number) => { limit = n; return q; },
      eq: (k: string, v: unknown) => { filters.push(r => r[k] === v); return q; },
      in: (k: string, values: unknown[]) => { filters.push(r => values.includes(r[k])); return q; },
      insert: (v: Row) => { operation = 'insert'; payload = v; return q; },
      update: (v: Row) => { operation = 'update'; payload = v; return q; },
      delete: () => { operation = 'delete'; return q; },
      maybeSingle: async () => { const r = result(); return { ...r, data: r.data?.[0] ?? null }; },
      single: async () => { const r = result(); return { ...r, data: r.data?.[0] ?? null }; },
      then: (resolve: (v: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return q;
  } } as unknown as SupabaseClient<Database>;
  state.db = db;
  const conversation = tables['conversations']?.[0];
  if (!conversation) throw new Error('missing fixture');
  return { db, tables, failures, conv: conversation as unknown as Database['public']['Tables']['conversations']['Row'] };
}
beforeEach(() => vi.clearAllMocks());
describe('stage 10 verified record execution', () => {
  it('reads back the saved order, line and conversation link with real financial values', async () => {
    const f = fixture(); const r = await executeRecordAction(f.db, f.conv, plan, 'item');
    expect(r).toMatchObject({ execution_status: 'نجح', confirmed: true, resulting_data: { order: { subtotal: 600, shipping_amount: 50, total: 650 }, quantity: 2 } });
    expect(f.tables['order_items']?.[0]).toMatchObject({ quantity: 2, unit_price: 300, total_price: 600 });
    expect(f.conv.order_id).toBe(f.tables['orders']?.[0]?.['id']);
  });
  it.each(['recipient_name', 'phone', 'governorate', 'shipping_address', 'quantity'])('does not invent a missing mandatory %s', async key => {
    const f = fixture(); const incomplete: Row = { ...inputs }; delete incomplete[key];
    const r = await executeRecordAction(f.db, f.conv, { ...plan, inputs: incomplete }, 'item');
    expect(r.execution_status).toBe('متوقف'); expect(r.confirmed).toBe(false); expect(f.tables['orders']).toHaveLength(0);
  });
  it.each(['customers:update', 'orders:insert', 'order_items:insert', 'conversations:update'])('does not confirm a failed %s', async operation => {
    const f = fixture(); f.failures.add(operation);
    const r = await executeRecordAction(f.db, f.conv, plan, 'item');
    expect(r.execution_status).toBe('فشل'); expect(r.confirmed).toBe(false);
    if (operation === 'customers:update' || operation === 'orders:insert' || operation === 'order_items:insert') expect(f.tables['orders']).toHaveLength(0);
    if (operation === 'conversations:update') expect(f.tables['orders']).toHaveLength(1);
  });
  it('reports the incomplete persisted order when rollback fails instead of claiming it was removed', async () => {
    const f = fixture(); f.failures.add('order_items:insert'); f.failures.add('orders:delete');
    const r = await executeRecordAction(f.db, f.conv, plan, 'item');
    expect(r).toMatchObject({ execution_status: 'فشل', confirmed: false, resulting_data: { incomplete_order: { id: expect.any(String) } } });
    expect(f.tables['orders']).toHaveLength(1);
  });
  it('does not create a second order when an unlinked shipped order already belongs to this customer', async () => {
    const f = fixture(); f.tables['orders']?.push({ id: 'existing', ...scope, customer_id: 'customer', status: 'shipped', is_test: true, is_active: true });
    const r = await executeRecordAction(f.db, f.conv, plan, 'item');
    expect(r.execution_status).toBe('متوقف'); expect(f.tables['orders']).toHaveLength(1);
  });
  it('cannot cancel another customer order even with its exact id', async () => {
    const f = fixture(); f.conv.order_id = 'foreign';
    f.tables['orders']?.push({ id: 'foreign', ...scope, customer_id: 'other', status: 'pending', is_test: true, is_active: true });
    const r = await executeRecordAction(f.db, f.conv, { ...plan, action: 'cancel_order' }, 'item');
    expect(r.confirmed).toBe(false); expect(f.tables['orders']?.[0]?.['status']).toBe('pending');
  });
});
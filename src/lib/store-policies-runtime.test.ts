import { beforeEach, expect, it, vi } from 'vitest';
const calls = vi.hoisted(() => ({ prompts: [] as { instructions: string; prompt: string }[] }));
vi.mock('ai', () => ({ streamText: (v: { instructions: string; prompt: string }) => {
  calls.prompts.push(v);
  return { text: Promise.resolve(calls.prompts.length === 1 ? '{"intent":"shipping","confidence":1,"product":"شنطة"}' : 'الشحن للقاهرة 60 جنيه. التوصيل خلال 3 أيام.'), usage: Promise.resolve({ inputTokens: 1, outputTokens: 1 }) };
} }));
vi.mock('@/core/ai/lovable.server', () => ({ resolveAi: async () => ({ provider: 'test', model: 'test', client: { responses: () => ({}) } }) }));
vi.mock('./billing.server', () => ({ billedAiCall: async (_s: unknown, _o: unknown, run: () => Promise<unknown>) => run() }));
import { runArchitecture } from './runtime.server';
beforeEach(() => { calls.prompts = []; });
it('reads workspace policies and tone freshly, answers shipping without requiring a product price', async () => {
  const reads: { table: string; field: string; value: unknown }[] = [];
  const rows: Record<string, unknown> = {
    workspaces: { system: 'ecommerce' }, architecture_versions: { id: 'version', status: 'active' }, architecture_nodes: [],
    store_policies: { shipping: '', delivery: 'التوصيل خلال 3 أيام', exchange: '', returns: '', inspection: '', other: '', tone: 'اكتب بالفصحى' },
    shipping_regions: [{ id: 'r', name: 'القاهرة', price: 60 }],
  };
  const db = { from: (table: string) => {
    const q = { select: () => q, eq: (field: string, value: unknown) => { reads.push({ table, field, value }); return q; }, in: () => q, order: () => q, limit: () => q, single: () => q, maybeSingle: () => q, then: (resolve: (v: unknown) => void) => resolve({ data: rows[table], error: null }) };
    return q;
  } };
  const result = await runArchitecture(db, 'workspace-one', 'الشحن للقاهرة بكام؟', 'sandbox');
  expect(result.reply).toContain('60 جنيه');
  expect(result.reply).toContain('خلال 3 أيام');
  expect(result.issues).toEqual([]);
  expect(calls.prompts[1]?.instructions).toContain('اكتب بالفصحى');
  expect(calls.prompts[1]?.prompt).toContain('"region":"القاهرة","price":60');
  expect(reads).toContainEqual({ table: 'store_policies', field: 'workspace_id', value: 'workspace-one' });
  expect(reads).toContainEqual({ table: 'shipping_regions', field: 'workspace_id', value: 'workspace-one' });
  expect(reads.some(r => r.table === 'catalog_items')).toBe(false);
});

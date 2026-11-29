import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINE2_STAGES, ENGINE2_VERSION } from '@/core/engine2/architecture';

const mock = vi.hoisted(() => ({ from: vi.fn(), middleware: vi.fn(), response: { data: [] as unknown[], error: null as { message: string } | null } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: 'authenticated' }));
vi.mock('@tanstack/react-start', () => ({
  createServerFn: () => ({ middleware: (m: unknown) => {
    mock.middleware(m);
    return { inputValidator: (validate: (v: unknown) => unknown) => ({
      handler: (handler: (v: unknown) => Promise<unknown>) => ({ data }: { data: unknown }) =>
        handler({ data: validate(data), context: { supabase: { from: mock.from } } }),
    }) };
  } }),
}));
import * as functions from './engine2.functions';

describe('architecture without standalone execution', () => {
  beforeEach(() => { mock.from.mockReset(); mock.response = { data: [], error: null }; });
  it('removes all three manual execution endpoints', () => {
    expect(Object.keys(functions).sort()).toEqual(['getEngine2', 'saveEngine2Prompt']);
  });
  it.each(['ecommerce', 'services'] as const)('reads only scoped prompts without run history for %s', async system => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), then: (resolve: (r: typeof mock.response) => unknown) => Promise.resolve(mock.response).then(resolve) };
    mock.from.mockReturnValue(query);
    mock.response.data = [{ component: 'topic', prompt: '  تعليمات المالك\n', attachments: [], updated_at: '2026-11-28' }];
    const result = await functions.getEngine2({ data: { workspaceId: '11111111-1111-4111-8111-111111111111', system } });
    expect(mock.middleware).toHaveBeenCalledWith(['authenticated']);
    expect(mock.from.mock.calls).toEqual([['engine2_prompts']]);
    expect(query.eq.mock.calls).toEqual([['workspace_id', '11111111-1111-4111-8111-111111111111'], ['system', system]]);
    expect(result).toEqual({ version: ENGINE2_VERSION, stages: ENGINE2_STAGES, prompts: mock.response.data });
    expect(result.stages.map(s => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it('reports a failed prompt read', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), then: (resolve: (r: typeof mock.response) => unknown) => Promise.resolve(mock.response).then(resolve) };
    mock.from.mockReturnValue(query);
    mock.response.error = { message: 'read failed' };
    await expect(functions.getEngine2({ data: { workspaceId: '11111111-1111-4111-8111-111111111111', system: 'ecommerce' } })).rejects.toThrow('read failed');
  });
});
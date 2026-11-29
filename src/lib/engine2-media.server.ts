import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import type { Attachment } from '@/core/media';
import { requireUnderstoodMedia, verifyEngine2Media } from '@/core/engine2/media';
import { understand } from './media.server';

type DB = SupabaseClient<Database>;
type Scope = { workspace_id: string; system: Database['public']['Enums']['business_system'] };
/** Reuse persisted understanding, and cache each success before another asset can fail. */
export async function prepareEngine2Media(db: DB, admin: DB, scope: Scope, atts: Attachment[], guidance = true): Promise<Attachment[]> {
  verifyEngine2Media(atts, scope.workspace_id, scope.system, guidance);
  // Each asset is cached on its own, in parallel, so several images finish in seconds instead of adding up.
  return Promise.all(atts.map(async (a): Promise<Attachment> => {
    const cache = await db.from('engine2_media').select('kind,mime,understood').eq('workspace_id', scope.workspace_id).eq('system', scope.system).eq('path', a.path).maybeSingle();
    if (cache.error) throw new Error(cache.error.message);
    if (cache.data && cache.data.kind === a.kind && cache.data.mime === a.mime) return { ...a, understood: cache.data.understood };
    const understood = requireUnderstoodMedia(await understand(db, [a]));
    const first = understood[0];
    if (!first?.understood) throw new Error('تعذر فهم المرفق');
    const saved = await admin.from('engine2_media').upsert({ ...scope, path: a.path, kind: a.kind, mime: a.mime, understood: first.understood }, { onConflict: 'workspace_id,system,path' });
    if (saved.error) throw new Error(saved.error.message);
    return first;
  }));
}
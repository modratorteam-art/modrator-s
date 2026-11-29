import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { EngineChangedError, selectionMatches, draftSelectionMatches, type ReplyEngine } from '@/core/engine2/selection';
export async function assertEngineCurrent(db: SupabaseClient<Database>, scope: { workspace_id: string; system: Database['public']['Enums']['business_system'] }, engine: ReplyEngine, revision: string | null) {
  const result = await db.from('system_settings').select('active_reply_engine,reply_engine_revision').eq('workspace_id', scope.workspace_id).eq('system', scope.system).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  if (!selectionMatches(result.data, engine, revision)) throw new EngineChangedError();
}
export async function draftEngineCurrent(db: SupabaseClient<Database>, draft: { workspace_id: string; system: Database['public']['Enums']['business_system']; origin: string; node_id: string | null; sources: unknown }) {
  if (draft.origin !== 'engine' || !(draft.node_id?.startsWith('engine2:') || draft.node_id?.startsWith('reply_engine'))) return true;
  const result = await db.from('system_settings').select('active_reply_engine,reply_engine_revision').eq('workspace_id', draft.workspace_id).eq('system', draft.system).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  return draftSelectionMatches(draft.origin, draft.node_id, draft.sources, result.data);
}
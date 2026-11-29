import { queryOptions, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getEngine2 } from './engine2.functions';
import type { Scope } from './scope';

export const engine2Query = (scope: Pick<Scope, 'workspaceId' | 'system'>) => queryOptions({
  queryKey: ['engine2', scope.workspaceId, scope.system],
  queryFn: () => getEngine2({ data: { workspaceId: scope.workspaceId, system: scope.system } }),
});
export type Engine2Data = Awaited<ReturnType<typeof getEngine2>>;

export function useEngine2Live(scope: Pick<Scope, 'workspaceId' | 'system'>) {
  const qc = useQueryClient();
  useEffect(() => {
    const channel = supabase.channel(`engine2-${scope.workspaceId}-${crypto.randomUUID()}`);
    for (const table of ['engine2_prompts', 'guidance_cards_v2', 'reply_conditions']) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `workspace_id=eq.${scope.workspaceId}` }, () => {
        void qc.invalidateQueries({ queryKey: ['engine2', scope.workspaceId, scope.system] });
        void qc.invalidateQueries({ queryKey: ['engine2-sources', scope.workspaceId, scope.system] });
      });
    }
    channel.subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [scope.workspaceId, scope.system, qc]);
}
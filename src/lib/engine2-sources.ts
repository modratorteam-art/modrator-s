import { queryOptions } from '@tanstack/react-query';
import { getEngine2Sources } from './engine2-sources.functions';
import type { Scope } from './scope';
export const engine2SourcesQuery = (scope: Pick<Scope, 'workspaceId' | 'system'>) => queryOptions({
  queryKey: ['engine2-sources', scope.workspaceId, scope.system],
  queryFn: () => getEngine2Sources({ data: { workspaceId: scope.workspaceId, system: scope.system } }),
});
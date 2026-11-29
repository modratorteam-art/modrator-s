import { queryOptions } from '@tanstack/react-query';
import { getReplyEngineSelection } from './reply-engine-selection.functions';
import type { Scope } from './scope';
export const replyEngineSelectionQuery = (scope: Pick<Scope, 'workspaceId' | 'system'>) => queryOptions({
  queryKey: ['reply-engine-selection', scope.workspaceId, scope.system],
  queryFn: () => getReplyEngineSelection({ data: { workspaceId: scope.workspaceId, system: scope.system } }),
  refetchInterval: 3000,
});
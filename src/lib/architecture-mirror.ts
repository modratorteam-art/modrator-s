import { queryOptions } from "@tanstack/react-query";
import { getArchitectureSnapshot } from "./architecture-mirror.functions";
import type { Scope } from "./scope";

export const architectureMirrorQuery = (scope: Scope) =>
  queryOptions({
    queryKey: ["architecture-mirror", scope.workspaceId],
    queryFn: () => getArchitectureSnapshot({ data: { workspaceId: scope.workspaceId } }),
    enabled: Boolean(scope.workspaceId),
    staleTime: 60_000,
  });

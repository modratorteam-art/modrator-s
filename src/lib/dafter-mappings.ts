import { queryOptions } from "@tanstack/react-query";
import { getDafterMappings } from "./dafter-mappings.functions";

export const dafterMappingsKey = (workspaceId: string) => ["dafter-mappings", workspaceId] as const;
export const dafterMappingsQuery = (workspaceId: string, page = 0, search = "") => queryOptions({
  queryKey: [...dafterMappingsKey(workspaceId), page, search],
  queryFn: () => getDafterMappings({ data: { workspaceId, page, search } }),
});
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getArchitecture, saveArchitecture } from "./architecture.functions";
import { useScope } from "./scope";
import type { OrderState } from "@/core/runtime/order";

export const architectureKey = (ws: string) => ["architecture", ws] as const;

export function useArchitecture() {
  const s = useScope();
  const load = useServerFn(getArchitecture);
  return useQuery({ queryKey: architectureKey(s.workspaceId), queryFn: () => load({ data: { workspaceId: s.workspaceId } }), staleTime: 60_000 });
}

export function useSaveArchitecture() {
  const s = useScope();
  const qc = useQueryClient();
  const save = useServerFn(saveArchitecture);
  return useMutation({
    mutationFn: (d: Omit<Parameters<typeof save>[0]["data"], "workspaceId">) => save({ data: { ...d, workspaceId: s.workspaceId } }),
    onSuccess: (r) => { if (r.ok) qc.invalidateQueries({ queryKey: architectureKey(s.workspaceId) }); },
  });
}

import { publishArchitecture, simulateMessage, stopArchitecture } from "./architecture.functions";

export function useSimulate() {
  const s = useScope();
  const run = useServerFn(simulateMessage);
  return useMutation({ mutationFn: (input: { message: string; recentMessages: { direction: "inbound" | "outbound"; body: string }[]; orderState?: OrderState }) => run({ data: { workspaceId: s.workspaceId, ...input } }) });
}

export function usePublishArchitecture() {
  const s = useScope();
  const qc = useQueryClient();
  const pub = useServerFn(publishArchitecture);
  return useMutation({
    mutationFn: (versionId: string) => pub({ data: { workspaceId: s.workspaceId, versionId } }),
    onSuccess: (r) => { if (r.ok) qc.invalidateQueries({ queryKey: architectureKey(s.workspaceId) }); },
  });
}

export function useStopArchitecture() {
  const s = useScope();
  const qc = useQueryClient();
  const stop = useServerFn(stopArchitecture);
  return useMutation({
    mutationFn: (versionId: string) => stop({ data: { workspaceId: s.workspaceId, versionId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: architectureKey(s.workspaceId) }),
  });
}

// Meta pixel (Conversions API) settings + recent events: hooks over server functions only.
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { flushPixelEvents, getPixelSettings, savePixelSettings } from "./pixel.functions";
import type { Scope } from "./scope";

export function usePixelSettings(s: Scope) {
  const fn = useServerFn(getPixelSettings);
  return useQuery(queryOptions({ queryKey: ["pixel", s.workspaceId], queryFn: () => fn({ data: { workspaceId: s.workspaceId } }) }));
}

export function useSavePixel(s: Scope) {
  const fn = useServerFn(savePixelSettings);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { pixelId: string; token?: string; testEventCode?: string; enabled: boolean }) => fn({ data: { workspaceId: s.workspaceId, ...v } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pixel", s.workspaceId] }),
  });
}

export function useFlushPixel(s: Scope) {
  const fn = useServerFn(flushPixelEvents);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => fn({ data: { workspaceId: s.workspaceId } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["pixel", s.workspaceId] }),
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  createGuidanceCards,
  deleteGuidanceCard,
  getGuidanceCapabilities,
  getGuidanceCards,
  updateGuidanceCard,
} from "./guidance.functions";
import type { Scope } from "./scope";

export const guidanceCardsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["guidance-cards", s.workspaceId],
    queryFn: () => getGuidanceCards({ data: { workspaceId: s.workspaceId } }),
  });
export const guidanceCapabilitiesQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["guidance-capabilities", s.workspaceId],
    queryFn: () => getGuidanceCapabilities({ data: { workspaceId: s.workspaceId } }),
  });
export function useGuidanceActions(s: Scope) {
  const qc = useQueryClient();
  const invalidate = () => qc.invalidateQueries({ queryKey: ["guidance-cards", s.workspaceId] });
  return {
    create: useMutation({
      mutationFn: (sourceText: string) =>
        createGuidanceCards({ data: { workspaceId: s.workspaceId, sourceText } }),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (v: { id: string; patch: Record<string, unknown> }) =>
        updateGuidanceCard({ data: { workspaceId: s.workspaceId, ...v } as any }),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteGuidanceCard({ data: { workspaceId: s.workspaceId, id } }),
      onSuccess: invalidate,
    }),
  };
}

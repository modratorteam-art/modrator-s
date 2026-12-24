import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  commitDistributedInstructions,
  distributeAndApplyInstructions,
  previewDistributedInstructions,
} from "./defined-cards-assistant.functions";
import type { CardId } from "@/core/defined-cards/types";

export interface AssistantPreviewItem {
  cardId: CardId;
  cardTitle: string;
  originalInstructions: string;
  newRule: string;
  reason: string;
  previewInstructions: string;
  isAppended: boolean;
  skipReason?: string;
}

export function useAssistantActions(workspaceId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["defined-cards", workspaceId] });
    void queryClient.invalidateQueries({ queryKey: ["store-policies", workspaceId] });
    void queryClient.invalidateQueries({ queryKey: ["catalog", workspaceId] });
  };
  return {
    distributeAndApply: useMutation({
      mutationFn: (merchantText: string) =>
        distributeAndApplyInstructions({ data: { workspaceId, merchantText } }),
      onSuccess: invalidate,
    }),
    preview: useMutation({
      mutationFn: (merchantText: string) =>
        previewDistributedInstructions({ data: { workspaceId, merchantText } }),
    }),
    commit: useMutation({
      mutationFn: (items: Array<{ cardId: CardId; rule: string }>) =>
        commitDistributedInstructions({ data: { workspaceId, items } }),
      onSuccess: invalidate,
    }),
  };
}

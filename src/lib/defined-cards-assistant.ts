import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  commitDistributedInstructions,
  distributeAndApplyInstructions,
  listAssistantProducts,
  previewDistributedInstructions,
  searchAssistantCustomers,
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

export function assistantCustomersQuery(workspaceId: string, search = "") {
  return queryOptions({
    queryKey: ["assistant-customers", workspaceId, search],
    queryFn: () => searchAssistantCustomers({ data: { workspaceId, search } }),
  });
}

export function assistantProductsQuery(workspaceId: string) {
  return queryOptions({
    queryKey: ["assistant-products", workspaceId],
    queryFn: () => listAssistantProducts({ data: { workspaceId } }),
  });
}

export interface AssistantDistributionInput {
  merchantText: string;
  customerId?: string | null;
  targetProductId?: string | null;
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
      mutationFn: (input: AssistantDistributionInput) =>
        distributeAndApplyInstructions({ data: { workspaceId, ...input } }),
      onSuccess: (result) => {
        invalidate();
        if ("createdOrder" in result && result.createdOrder) {
          void queryClient.invalidateQueries({ queryKey: ["orders", workspaceId] });
          void queryClient.invalidateQueries({ queryKey: ["customers", workspaceId] });
          void queryClient.invalidateQueries({ queryKey: ["assistant-customers", workspaceId] });
        }
      },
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

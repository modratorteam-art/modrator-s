import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getDefinedCards,
  resetDefinedCardToDefault,
  saveDefinedCard,
} from "./defined-cards.functions";
import type { CardId, StoreCardContent } from "@/core/defined-cards/types";

export const definedCardsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: ["defined-cards", workspaceId],
    queryFn: () => getDefinedCards({ data: { workspaceId } }),
    enabled: Boolean(workspaceId),
    staleTime: 60_000,
  });

export function useDefinedCardActions(workspaceId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["defined-cards", workspaceId] });
  return {
    saveCard: useMutation({
      mutationFn: (payload: {
        cardId: CardId;
        instructions: string;
        examples: string[];
        isActive: boolean;
      }) => saveDefinedCard({ data: { workspaceId, ...payload } }),
      onSuccess: invalidate,
    }),
    resetCard: useMutation({
      mutationFn: (cardId: CardId) => resetDefinedCardToDefault({ data: { workspaceId, cardId } }),
      onSuccess: invalidate,
    }),
  };
}

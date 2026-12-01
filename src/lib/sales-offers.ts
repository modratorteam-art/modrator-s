import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteSalesOffer, getSalesOffers, saveSalesOffer } from "./sales-offers.functions";

export type SalesOffer = {
  id: string;
  title: string;
  details: string;
  discount_percent: number | null;
  active: boolean;
  created_at: string;
  updated_at: string;
};
export const salesOffersQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: ["sales-offers", workspaceId],
    queryFn: () => getSalesOffers({ data: { workspaceId } }),
  });
export function useSalesOfferActions(workspaceId: string) {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ["sales-offers", workspaceId] });
  return {
    save: useMutation({
      mutationFn: (offer: {
        id?: string;
        title: string;
        details: string;
        discountPercent: number | null;
        active: boolean;
      }) => saveSalesOffer({ data: { workspaceId, ...offer } }),
      onSuccess,
    }),
    remove: useMutation({
      mutationFn: (id: string) => deleteSalesOffer({ data: { workspaceId, id } }),
      onSuccess,
    }),
  };
}

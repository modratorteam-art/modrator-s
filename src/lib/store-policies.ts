import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { getStorePolicies, saveShippingRegion, deleteShippingRegion, saveDefaultShippingFee } from './store-policies.functions';
export const storePoliciesQuery = (workspaceId: string) => queryOptions({ queryKey: ['store-policies', workspaceId], queryFn: () => getStorePolicies({ data: { workspaceId } }) });
export function useStorePolicyActions(workspaceId: string) {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ['store-policies', workspaceId] });
  return {
    saveRegion: useMutation({ mutationFn: (v: { id?: string; region: { name: string; price: number } }) => saveShippingRegion({ data: { workspaceId, ...v } }), onSuccess }),
    deleteRegion: useMutation({ mutationFn: (id: string) => deleteShippingRegion({ data: { workspaceId, id } }), onSuccess }),
    saveDefaultShippingFee: useMutation({ mutationFn: (defaultShippingFee: number | null) => saveDefaultShippingFee({ data: { workspaceId, defaultShippingFee } }), onSuccess }),
  };
}

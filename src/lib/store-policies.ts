import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { getStorePolicies, saveStorePolicies, saveResponseTone, saveShippingRegion, deleteShippingRegion } from './store-policies.functions';
import type { Policies } from '@/core/runtime/store-policies';
export const storePoliciesQuery = (workspaceId: string) => queryOptions({ queryKey: ['store-policies', workspaceId], queryFn: () => getStorePolicies({ data: { workspaceId } }) });
export function useStorePolicyActions(workspaceId: string) {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: ['store-policies', workspaceId] });
  return {
    savePolicies: useMutation({ mutationFn: (policies: Policies) => saveStorePolicies({ data: { workspaceId, policies } }), onSuccess }),
    saveTone: useMutation({ mutationFn: (tone: string) => saveResponseTone({ data: { workspaceId, tone } }), onSuccess }),
    saveRegion: useMutation({ mutationFn: (v: { id?: string; region: { name: string; price: number } }) => saveShippingRegion({ data: { workspaceId, ...v } }), onSuccess }),
    deleteRegion: useMutation({ mutationFn: (id: string) => deleteShippingRegion({ data: { workspaceId, id } }), onSuccess }),
  };
}

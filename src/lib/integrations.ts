// Integrations, deliveries, wallet and usage: queries + mutations. Writes go only through server functions.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { checkChannel, getIntegrationStatus, getMessengerHandoverAlert, resolveDelivery, runRecovery, saveChannelConfig, sendReplyDraft } from "./channels.functions";
import { scopeKey, type Scope } from "./scope";

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function useIntegrationStatus() {
  const fn = useServerFn(getIntegrationStatus);
  return (s: Scope) => queryOptions({
    queryKey: ["integrations", ...scopeKey(s)],
    queryFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }),
  });
}

/** Recent, unresolved Messenger handover conflict of the active workspace (null = no page connected). */
export function useHandoverAlert() {
  const fn = useServerFn(getMessengerHandoverAlert);
  return (s: Scope) => queryOptions({
    queryKey: ["handover-alert", ...scopeKey(s)],
    queryFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }),
    staleTime: 60_000,
  });
}

export const walletQuery = (s: Scope) => queryOptions({
  queryKey: ["wallet", s.workspaceId],
  queryFn: async () => {
    const w = must(await supabase.from("wallets").select("*").eq("workspace_id", s.workspaceId).maybeSingle());
    const tx = must(await supabase.from("wallet_transactions").select("*").eq("workspace_id", s.workspaceId).order("created_at", { ascending: false }).limit(20));
    return { wallet: w, transactions: tx };
  },
});

export const usageQuery = (s: Scope) => queryOptions({
  queryKey: ["usage", ...scopeKey(s)],
  queryFn: async () => must(await supabase.from("usage_records").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("created_at", { ascending: false }).limit(30)),
});

export const reviewDeliveriesQuery = (s: Scope) => queryOptions({
  queryKey: ["deliveries-review", ...scopeKey(s)],
  queryFn: async () => must(await supabase.from("outbound_deliveries").select("id, channel, status, attempts, last_error, updated_at, conversation_id").eq("workspace_id", s.workspaceId).eq("system", s.system).in("status", ["unknown", "exhausted", "failed"]).order("updated_at", { ascending: false }).limit(20)),
});

function useInvalidate(s: Scope) {
  const qc = useQueryClient();
  return () => {
    for (const k of ["integrations", "deliveries-review", "usage", "conversations", "handover-alert"]) qc.invalidateQueries({ queryKey: [k, ...scopeKey(s)] });
  };
}

export function useSaveChannel(s: Scope) {
  const fn = useServerFn(saveChannelConfig); const inv = useInvalidate(s);
  return useMutation({ mutationFn: (v: { channel: "messenger" | "whatsapp"; externalId: string }) => fn({ data: { workspaceId: s.workspaceId, system: s.system, ...v } }), onSettled: inv });
}
export function useCheckChannel(s: Scope) {
  const fn = useServerFn(checkChannel); const inv = useInvalidate(s);
  return useMutation({ mutationFn: (channel: "messenger" | "whatsapp") => fn({ data: { workspaceId: s.workspaceId, system: s.system, channel } }), onSettled: inv });
}
export function useSendDraft(s: Scope) {
  const fn = useServerFn(sendReplyDraft); const inv = useInvalidate(s);
  return useMutation({ mutationFn: (draftId: string) => fn({ data: { draftId } }), onSettled: inv });
}
export function useResolveDelivery(s: Scope) {
  const fn = useServerFn(resolveDelivery); const inv = useInvalidate(s);
  return useMutation({ mutationFn: (v: { deliveryId: string; action: "resend" | "mark_failed" }) => fn({ data: v }), onSettled: inv });
}
export function useRunRecovery(s: Scope) {
  const fn = useServerFn(runRecovery); const inv = useInvalidate(s);
  return useMutation({ mutationFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }), onSettled: inv });
}

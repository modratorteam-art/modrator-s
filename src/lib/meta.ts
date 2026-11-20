// Facebook page connection + platform Meta settings: client hooks over meta.functions.
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  connectMessengerPage, deleteMetaSecret, disconnectMessenger, getMetaSettings, listMessengerPages, saveMessengerSettings,
  saveWhatsAppSettings, startMessengerConnect, getWhatsAppSignupConfig, completeWhatsAppSignup, disconnectWhatsApp, connectWhatsAppManual, testMessengerConnection, testWhatsAppConnection, testWhatsAppWebhook, syncMetaBaseUrl,
} from "./meta.functions";
import { scopeKey, type Scope } from "./scope";

function useInv(s: Scope) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["integrations", ...scopeKey(s)] });
}

export function useStartMessengerConnect(s: Scope) {
  const fn = useServerFn(startMessengerConnect);
  return useMutation({ mutationFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }) });
}
export function useMessengerPages() {
  const fn = useServerFn(listMessengerPages);
  return (state: string) => queryOptions({ queryKey: ["meta-pages", state], queryFn: () => fn({ data: { state } }), retry: false, staleTime: Infinity });
}
export function useConnectMessengerPage(s: Scope) {
  const fn = useServerFn(connectMessengerPage); const inv = useInv(s);
  return useMutation({ mutationFn: (v: { state: string; pageId: string }) => fn({ data: v }), onSettled: inv });
}
export function useDisconnectMessenger(s: Scope) {
  const fn = useServerFn(disconnectMessenger); const inv = useInv(s);
  return useMutation({ mutationFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }), onSettled: inv });
}
export function useMetaSettings() {
  const fn = useServerFn(getMetaSettings);
  return useQuery({ queryKey: ["meta-settings"], queryFn: () => fn() });
}
function useInvSettings() { const qc = useQueryClient(); return () => qc.invalidateQueries({ queryKey: ["meta-settings"] }); }
export function useSaveMessengerSettings() {
  const fn = useServerFn(saveMessengerSettings); const inv = useInvSettings();
  return useMutation({ mutationFn: (v: { appId: string; graphVersion: string; publicBaseUrl: string; appSecret?: string | undefined; verifyToken?: string | undefined }) => fn({ data: v }), onSettled: inv });
}
export function useSaveWhatsAppSettings() {
  const fn = useServerFn(saveWhatsAppSettings); const inv = useInvSettings();
  return useMutation({ mutationFn: (v: { configId: string; phoneNumberId: string; wabaId: string; accessToken?: string | undefined; verifyToken?: string | undefined }) => fn({ data: v }), onSettled: inv });
}
export function useDeleteMetaSecret() {
  const fn = useServerFn(deleteMetaSecret); const inv = useInvSettings();
  return useMutation({ mutationFn: (slot: "appSecret" | "verifyToken" | "waToken" | "waVerify") => fn({ data: { slot } }), onSettled: inv });
}
export function useSyncMetaBaseUrl() {
  const fn = useServerFn(syncMetaBaseUrl); const inv = useInvSettings();
  return useMutation({ mutationFn: (v: { origin: string; force?: boolean }) => fn({ data: v }), onSettled: inv });
}
export function useTestMessenger() {
  const fn = useServerFn(testMessengerConnection);
  return useMutation({ mutationFn: () => fn() });
}
export function useTestWhatsApp() {
  const fn = useServerFn(testWhatsAppConnection);
  return useMutation({ mutationFn: () => fn() });
}

export function useWhatsAppSignupConfig() {
  const fn = useServerFn(getWhatsAppSignupConfig);
  return useQuery({ queryKey: ["wa-signup-config"], queryFn: () => fn(), staleTime: 60_000 });
}
export function useCompleteWhatsAppSignup(s: Scope) {
  const fn = useServerFn(completeWhatsAppSignup); const inv = useInv(s);
  return useMutation({ mutationFn: (v: { code: string; phoneNumberId: string; wabaId: string; coexistence: boolean }) => fn({ data: { workspaceId: s.workspaceId, system: s.system, ...v } }), onSettled: inv });
}
export function useDisconnectWhatsApp(s: Scope) {
  const fn = useServerFn(disconnectWhatsApp); const inv = useInv(s);
  return useMutation({ mutationFn: () => fn({ data: { workspaceId: s.workspaceId, system: s.system } }), onSettled: inv });
}
export function useTestWhatsAppWebhook() {
  const fn = useServerFn(testWhatsAppWebhook); const qc = useQueryClient();
  return useMutation({ mutationFn: () => fn(), onSettled: () => qc.invalidateQueries() });
}
/** TEMPORARY manual WhatsApp link (no OAuth). */
export function useConnectWhatsAppManual(s: Scope) {
  const fn = useServerFn(connectWhatsAppManual); const inv = useInv(s);
  return useMutation({ mutationFn: (d: { phoneNumberId?: string; wabaId?: string; token?: string }) => fn({ data: { workspaceId: s.workspaceId, system: s.system, ...d } }), onSettled: inv });
}

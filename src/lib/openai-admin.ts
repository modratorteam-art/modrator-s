// UI hooks for OpenAI key/model administration (writes via src/lib/openai-admin.functions.ts).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import * as F from "./openai-admin.functions";

const KEYS = ["openai-settings", "admin-pricing"];
function useM<I, O>(fn: (i: I) => Promise<O>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => { for (const k of KEYS) qc.invalidateQueries({ queryKey: [k] }); } });
}

export function useOpenAiSettings() { const fn = useServerFn(F.getOpenAiSettings); return useQuery({ queryKey: ["openai-settings"], queryFn: () => fn() }); }
export function useSaveOpenAiKey() { const fn = useServerFn(F.saveOpenAiKeyFn); return useM((v: { kind: "admin" | "usage"; key: string }) => fn({ data: v })); }
export function useTestOpenAiKey() { const fn = useServerFn(F.testOpenAiKeyFn); return useM((v: { kind: "admin" | "usage" }) => fn({ data: v })); }
export function useSetOpenAiKeyEnabled() { const fn = useServerFn(F.setOpenAiKeyEnabledFn); return useM((v: { kind: "admin" | "usage"; enabled: boolean }) => fn({ data: v })); }
export function useSaveOpenAiModels() { const fn = useServerFn(F.saveOpenAiModelsFn); return useM((v: { chat: string; transcribe: string }) => fn({ data: v })); }

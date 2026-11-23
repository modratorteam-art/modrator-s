// Client hooks for the store-owner support assistant ("استفسارات النظام").
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { scopeKey, type Scope } from "./scope";
import { askSystemInquiry } from "./system-inquiry.functions";
import { uploadChatMedia } from "./media";
import { parseInquiryAnswer, type Diagnosis } from "@/core/inquiry";

export type InquiryThread = Database["public"]["Tables"]["system_inquiry_threads"]["Row"];
export type InquiryMessage = Omit<Database["public"]["Tables"]["system_inquiry_messages"]["Row"], "diagnosis"> & { diagnosis: Diagnosis | null };

export const inquiryThreadsQuery = (s: Scope) => queryOptions({
  queryKey: ["inquiry-threads", ...scopeKey(s)],
  queryFn: async () => {
    const r = await supabase.from("system_inquiry_threads").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).order("updated_at", { ascending: false }).limit(100);
    if (r.error) throw new Error(r.error.message);
    return r.data;
  },
});

export const inquiryMessagesQuery = (s: Scope, threadId: string | null) => queryOptions({
  queryKey: ["inquiry-messages", ...scopeKey(s), threadId],
  enabled: !!threadId,
  queryFn: async (): Promise<InquiryMessage[]> => {
    const r = await supabase.from("system_inquiry_messages").select("*").eq("workspace_id", s.workspaceId).eq("system", s.system).eq("thread_id", threadId!).order("created_at", { ascending: true }).limit(500);
    if (r.error) throw new Error(r.error.message);
    return r.data.map((m) => ({ ...m, diagnosis: m.role === "assistant" && m.diagnosis ? parseInquiryAnswer({ markdown_text: m.text, diagnosis: m.diagnosis }).diagnosis : null }));
  },
});

export const uploadInquiryImage = (s: Scope, file: Blob) => uploadChatMedia(s.workspaceId, `inquiry/${s.system}`, file);

export function useAskInquiry(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(askSystemInquiry);
  return useMutation({
    mutationFn: (v: { threadId: string | null; text: string; imagePath: string | null }) => fn({ data: { ...v, workspaceId: s.workspaceId, system: s.system } }),
    onSettled: (r) => {
      qc.invalidateQueries({ queryKey: ["inquiry-threads", ...scopeKey(s)] });
      if (r?.threadId) qc.invalidateQueries({ queryKey: ["inquiry-messages", ...scopeKey(s), r.threadId] });
    },
  });
}

export function useDeleteInquiryThread(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await supabase.from("system_inquiry_threads").delete().eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system);
      if (r.error) throw new Error(r.error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["inquiry-threads", ...scopeKey(s)] }),
  });
}

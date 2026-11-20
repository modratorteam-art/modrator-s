// Hooks for test (sandbox) conversations. Real lists/stats exclude is_test rows; these queries include only them.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { scopeKey, type Scope } from "./scope";
import type { Attachment } from "@/core/media";
import { createTestConversation, retryTestMessage, sendTestCustomerMessage } from "./sandbox.functions";

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const testConversationsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), "tests"],
    queryFn: async () =>
      must(await supabase.from("conversations").select("id, subject, channel, status, last_message_at, created_at")
        .eq("workspace_id", s.workspaceId).eq("system", s.system).eq("is_test", true)
        .order("created_at", { ascending: false })),
  });

export const testConversationQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), id, "test"],
    queryFn: async () => {
      const [c, m] = await Promise.all([
        supabase.from("conversations").select("*").eq("id", id).eq("is_test", true).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle(),
        supabase.from("messages").select("*").eq("conversation_id", id).order("created_at"),
      ]);
      return { conversation: must(c), messages: must(m) ?? [] };
    },
  });

export function useCreateTestConversation(s: Scope) {
  const qc = useQueryClient();
  const fn = useServerFn(createTestConversation);
  return useMutation({
    mutationFn: (v: { system: Scope["system"]; channel: "messenger" | "whatsapp" }) => fn({ data: { workspaceId: s.workspaceId, ...v } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations"] }),
  });
}

export function useSendTestMessage(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(sendTestCustomerMessage);
  return useMutation({
    mutationFn: (v: { text: string; attachments: Attachment[] }) => fn({ data: { conversationId, text: v.text, attachments: v.attachments.map(({ kind, path, mime }) => ({ kind, path, mime })) } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

export function useRetryTestMessage(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(retryTestMessage);
  return useMutation({
    mutationFn: (messageId: string) => fn({ data: { conversationId, messageId } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

/** Map engine/draft states to the five reply states shown in the test chat. */
export type ReplyState = "processing" | "ready" | "needs_review" | "rejected" | "failed";
export function replyState(eventStatus: string | null | undefined, draftStatus: string | null | undefined): ReplyState {
  if (eventStatus === "failed" || draftStatus === "send_failed") return "failed";
  if (draftStatus === "cancelled") return "rejected";
  if (draftStatus === "needs_review" || draftStatus === "draft") return "needs_review";
  if (draftStatus === "approved" || draftStatus === "simulated_sent" || draftStatus === "sent") return "ready";
  if (eventStatus === "processed") return "needs_review"; // processed but held (no auto reply) → human decides
  return "processing";
}

/** Per-reply review in the test chat: "approved" = fit for real customers, "needs_edit" = fixed via a guidance card. */
export type ReplyVerdict = "approved" | "needs_edit";
export const testReviewsQuery = (s: Scope, conversationId: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), conversationId, "reviews"],
    queryFn: async () => {
      const rows = must(await supabase.from("test_reply_reviews").select("message_id, verdict").eq("conversation_id", conversationId));
      return Object.fromEntries((rows ?? []).map((r) => [r.message_id, r.verdict as ReplyVerdict])) as Record<string, ReplyVerdict>;
    },
  });

export function useReviewTestReply(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { messageId: string; verdict: ReplyVerdict }) => {
      const { data: u } = await supabase.auth.getUser();
      if (!u.user) throw new Error("سجّل الدخول أولًا");
      must(await supabase.from("test_reply_reviews").upsert({ workspace_id: s.workspaceId, system: s.system, conversation_id: conversationId, message_id: v.messageId, verdict: v.verdict, reviewed_by: u.user.id }, { onConflict: "message_id" }).select("id"));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId, "reviews"] }),
  });
}

/** Guidance cards used per inbound message (reply_drafts.message_id is the inbound message the reply answers). */
export const testCardsUsedQuery = (s: Scope, conversationId: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), conversationId, "cards-used"],
    queryFn: async () => {
      const [d, g] = await Promise.all([
        supabase.from("reply_drafts").select("message_id, event_id").eq("conversation_id", conversationId),
        supabase.from("guidance_decisions").select("event_id, card_ids").eq("conversation_id", conversationId),
      ]);
      const byEvent = new Map((must(g) ?? []).map((x) => [x.event_id, x.card_ids]));
      const out: Record<string, string[]> = {};
      for (const r of must(d) ?? []) if (r.message_id && r.event_id) out[r.message_id] = byEvent.get(r.event_id) ?? [];
      return out;
    },
  });

/** Service/product items each test reply relied on (from the reply's recorded sources), keyed by inbound message id. */
export const testItemsUsedQuery = (s: Scope, conversationId: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), conversationId, "items-used"],
    queryFn: async () => {
      const d = await supabase.from("reply_drafts").select("message_id, sources").eq("conversation_id", conversationId);
      const out: Record<string, string[]> = {};
      for (const r of must(d) ?? []) {
        if (!r.message_id) continue;
        const src = Array.isArray(r.sources) ? (r.sources as { id?: string; kind?: string }[]) : [];
        out[r.message_id] = src.filter((x) => x?.kind === "item" && typeof x.id === "string").map((x) => x.id!.replace(/^item:/, ""));
      }
      return out;
    },
  });

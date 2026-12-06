// Customers, channels, conversations, messages.
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { useServerFn } from "@tanstack/react-start";
import { scopeKey, type Scope } from "./scope";
import { submitManualReply } from "./manual-reply.functions";

type T = Database["public"]["Tables"];
export type Customer = T["customers"]["Row"];
export type ChannelKind = Database["public"]["Enums"]["channel_kind"];
export type ConversationStatus = Database["public"]["Enums"]["conversation_status"];

function must<D>(r: { data: D; error: { message: string } | null }): D {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const customersQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["customers", ...scopeKey(s)],
    queryFn: async () =>
      must(
        await supabase
          .from("customers")
          .select("*, customer_channels(channel)")
          
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("updated_at", { ascending: false }),
      ),
  });

export const customerQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["customers", ...scopeKey(s), id],
    queryFn: async () => {
      const ops = s.system === "ecommerce"
        ? supabase.from("orders").select("id, reference, total, currency, status, created_at").eq("customer_id", id).order("created_at", { ascending: false })
        : supabase.from("bookings").select("id, scheduled_at, status, created_at, catalog_items(name)").eq("customer_id", id).order("created_at", { ascending: false });
      const [c, ch, conv, op] = await Promise.all([
        supabase.from("customers").select("*").eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle(),
        supabase.from("customer_channels").select("*").eq("customer_id", id).order("created_at"),
        supabase.from("conversations").select("id, subject, channel, status, last_message_at").eq("customer_id", id).order("last_message_at", { ascending: false, nullsFirst: false }),
        ops,
      ]);
      return {
        customer: must(c),
        channels: must(ch),
        conversations: must(conv),
        operations: must(op as { data: unknown[] | null; error: { message: string } | null }) ?? [],
      };
    },
  });

export function useSaveCustomer(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, input }: { id?: string; input: Partial<Pick<Customer, "name" | "phone" | "email" | "notes" | "status" | "alternate_phone" | "governorate" | "city" | "address" | "landmark">> }) => {
      if (id) return must(await supabase.from("customers").update(input).eq("id", id).select().single());
      return must(
        await supabase
          .from("customers")
          .insert({ name: input.name ?? "", phone: input.phone ?? null, email: input.email ?? null, notes: input.notes ?? null, alternate_phone: input.alternate_phone ?? null, governorate: input.governorate ?? null, city: input.city ?? null, address: input.address ?? null, landmark: input.landmark ?? null, workspace_id: s.workspaceId, system: s.system })
          .select()
          .single(),
      );
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customers", ...scopeKey(s)] }),
  });
}

/** Permanent delete (owner/admin): channels go with it; conversations stay, unlinked. */
export function useDeleteCustomer(s: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const rows = must(await supabase.from("customers").delete().eq("id", id).eq("workspace_id", s.workspaceId).select("id"));
      if (!rows?.length) throw new Error("لا تملك صلاحية الحذف");
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["customers", ...scopeKey(s)] }); qc.invalidateQueries({ queryKey: ["dashboard", ...scopeKey(s)] }); },
  });
}

export function useAddChannel(s: Scope, customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { channel: ChannelKind; handle: string }) =>
      void must(await supabase.from("customer_channels").insert({ ...v, customer_id: customerId, workspace_id: s.workspaceId, system: s.system })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customers", ...scopeKey(s), customerId] }),
  });
}

export function useDeleteChannel(s: Scope, customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => void must(await supabase.from("customer_channels").delete().eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customers", ...scopeKey(s), customerId] }),
  });
}

export const conversationsQuery = (s: Scope) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s)],
    queryFn: async () =>
      must(
        await supabase
          .from("conversations")
          .select("*, customers(name)")
          
          .eq("workspace_id", s.workspaceId)
          .eq("system", s.system)
          .order("last_message_at", { ascending: false, nullsFirst: false }),
      ),
  });

export const conversationQuery = (s: Scope, id: string) =>
  queryOptions({
    queryKey: ["conversations", ...scopeKey(s), id],
    queryFn: async () => {
      const [c, m, e] = await Promise.all([
        supabase.from("conversations").select("*, customers(id, name)").eq("id", id).eq("workspace_id", s.workspaceId).eq("system", s.system).maybeSingle(),
        supabase.from("messages").select("*").eq("conversation_id", id).order("created_at"),
        supabase.from("conversation_events").select("*").eq("conversation_id", id).order("created_at"),
      ]);
      return { conversation: must(c), messages: must(m), events: must(e) };
    },
  });

export function useUpdateConversation(s: Scope, id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { status?: ConversationStatus }) =>
      void must(await supabase.from("conversations").update(v).eq("id", id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }),
  });
}

export function useAddNote(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) =>
      void must(
        await supabase.from("messages").insert({
          body, direction: "note", author_id: s.userId, conversation_id: conversationId, workspace_id: s.workspaceId, system: s.system,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s), conversationId] }),
  });
}

/** Team reply typed in the chat: saved as an approved reply; the caller then sends it through the channel. */
export function useManualReply(s: Scope, conversationId: string) {
  const qc = useQueryClient();
  const fn = useServerFn(submitManualReply);
  return useMutation({
    mutationFn: (v: { body: string; attachments?: { kind: "image" | "audio"; path: string; mime: string }[] }) => fn({ data: { conversationId, ...v } }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["conversations", ...scopeKey(s)] }),
  });
}

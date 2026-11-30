// Manual reply (server-only): stores the team's reply as an approved outbox row; sending is a separate step (deliverDraft).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export async function manualReply(db: DB, userId: string, a: { conversationId: string; body: string; attachments?: Json }) {
  const conv = await db.from("conversations").select("id, workspace_id, system").eq("id", a.conversationId).maybeSingle();
  if (conv.error) throw new Error(conv.error.message);
  if (!conv.data) throw new Error("المحادثة غير موجودة");
  const lastIn = await db.from("messages").select("id").eq("conversation_id", conv.data.id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const draft = await db.from("reply_drafts").insert({
    workspace_id: conv.data.workspace_id, system: conv.data.system, conversation_id: conv.data.id, message_id: lastIn.data?.id ?? null,
    origin: "manual", mode: "human", body: a.body, status: "approved", created_by: userId, attachments: a.attachments ?? [],
  }).select("id").single();
  if (draft.error) throw new Error(draft.error.message);
  return { draftId: draft.data.id };
}

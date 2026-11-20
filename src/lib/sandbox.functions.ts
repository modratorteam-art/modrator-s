// Test (sandbox) conversations: simulate Messenger/WhatsApp locally while running the REAL engine pipeline.
// Nothing here calls Meta: deliverDraft short-circuits test conversations and a DB trigger blocks real deliveries.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const system = z.enum(["services", "ecommerce"]);
const channel = z.enum(["messenger", "whatsapp"]);

export const createTestConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), system, channel }))
  .handler(async ({ data, context }) => {
    // Authorization: caller must be an active member of the workspace (checked under RLS as the caller).
    const m = await context.supabase.from("workspace_members").select("id").eq("workspace_id", data.workspaceId).eq("user_id", context.userId).eq("status", "active").maybeSingle();
    if (!m.data) throw new Error("لا تملك صلاحية على مساحة العمل هذه");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const scope = { workspace_id: data.workspaceId, system: data.system };
    const label = data.channel === "whatsapp" ? "WhatsApp" : "Messenger";
    const cust = await db.from("customers").insert({ ...scope, name: `عميل تجريبي (${label})`, is_test: true }).select("id").single();
    if (cust.error) throw new Error(cust.error.message);
    const conv = await db.from("conversations").insert({ ...scope, customer_id: cust.data.id, channel: data.channel, subject: `محادثة تجريبية — ${label}`, is_test: true }).select("id").single();
    if (conv.error) throw new Error(conv.error.message);
    return { id: conv.data.id };
  });

async function runEngine(ctx: { supabase: any; userId: string }, conversationId: string, messageId: string, text: string) {
  const { processEvent } = await import("./engine.server");
  const { lovableIntentProvider } = await import("@/core/ai/lovable.server");
  const { deliverDraft } = await import("./channels.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  try {
    const out = await processEvent(ctx.supabase, ctx.userId, { conversationId, eventType: "customer_message", text, messageId, dedupeKey: `test:${messageId}` }, lovableIntentProvider);
    const drafts = (out as { drafts?: string[] }).drafts ?? [];
    for (const d of drafts) await deliverDraft(supabaseAdmin, d, { onlyAuto: true, actorId: ctx.userId });
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

async function loadTestConv(db: any, id: string) {
  const c = (await db.from("conversations").select("id, workspace_id, system, is_test").eq("id", id).maybeSingle()).data;
  if (!c) throw new Error("المحادثة غير موجودة أو لا تملك صلاحية الوصول");
  if (!c.is_test) throw new Error("هذه ليست محادثة تجريبية");
  return c as { id: string; workspace_id: string; system: "services" | "ecommerce" };
}

/** Simulate an inbound customer message, then run the real processing cycle. */
export const sendTestCustomerMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(), text: z.string().trim().max(4000),
    attachments: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(4).default([]),
  }).refine((v) => v.text.length > 0 || v.attachments.length > 0, "الرسالة فارغة"))
  .handler(async ({ data, context }) => {
    const c = await loadTestConv(context.supabase, data.conversationId);
    const prefix = `${c.workspace_id}/${c.id}/`;
    if (data.attachments.some((a) => !a.path.startsWith(prefix) || a.path.includes(".."))) throw new Error("مرفق غير صالح");
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    // Understand images / voice notes (description / transcript) so the engines read them like text.
    const { understand } = await import("./media.server");
    const { mediaText } = await import("@/core/media");
    const atts = await understand(db, data.attachments);
    const engineText = mediaText(data.text, atts);
    const ts = new Date().toISOString();
    const msg = await db.from("messages").insert({ workspace_id: c.workspace_id, system: c.system, conversation_id: c.id, direction: "inbound", body: data.text, simulated: true, attachments: atts as never }).select("id").single();
    if (msg.error) throw new Error(msg.error.message);
    await db.from("conversations").update({ last_message_at: ts }).eq("id", c.id);
    const r = await runEngine(context, c.id, msg.data.id, engineText);
    return { messageId: msg.data.id, ...r };
  });

/** Retry processing of a test message whose engine event failed (same dedupe key → no double execution). */
export const retryTestMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversationId: z.string().uuid(), messageId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const c = await loadTestConv(context.supabase, data.conversationId);
    const m = (await context.supabase.from("messages").select("id, body, attachments").eq("id", data.messageId).eq("conversation_id", c.id).eq("direction", "inbound").maybeSingle()).data;
    if (!m) throw new Error("الرسالة غير موجودة");
    const { mediaText, parseAttachments } = await import("@/core/media");
    return runEngine(context, c.id, m.id, mediaText(m.body, parseAttachments(m.attachments)));
  });

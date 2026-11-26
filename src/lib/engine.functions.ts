// Server functions for the engines. Every call is authenticated; RLS scopes all data to the caller's workspaces.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const processConversationEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(),
    eventType: z.enum(["customer_message", "test_message", "resume"]),
    text: z.string().max(4000).optional(),
    messageId: z.string().uuid().optional(),
    dedupeKey: z.string().min(1).max(200),
  }))
  .handler(async ({ data, context }) => {
    const { processEvent } = await import("./engine.server");
    return JSON.parse(JSON.stringify(await processEvent(context.supabase, context.userId, data)));
  });

export const submitManualReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(), body: z.string().max(4000), reason: z.string().max(500).nullable(),
    attachments: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(4).default([]),
  }).refine((v) => v.body.trim().length > 0 || v.attachments.length > 0, "الرد فارغ"))
  .handler(async ({ data, context }) => {
    if (data.attachments.length) {
      const c = (await context.supabase.from("conversations").select("workspace_id").eq("id", data.conversationId).maybeSingle()).data;
      if (!c) throw new Error("المحادثة غير موجودة");
      const prefix = `${c.workspace_id}/${data.conversationId}/`;
      if (data.attachments.some((a) => !a.path.startsWith(prefix) || a.path.includes(".."))) throw new Error("مرفق غير صالح");
    }
    const { manualReply } = await import("./engine.server");
    return manualReply(context.supabase, context.userId, { ...data, body: data.body.trim() });
  });

export const resumeAutomation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversationId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { resumeAuto } = await import("./engine.server");
    return resumeAuto(context.supabase, context.userId, data.conversationId);
  });

export const runWorkflowTimeouts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { runDueTimeouts } = await import("./engine.server");
    return runDueTimeouts(context.supabase, context.userId);
  });

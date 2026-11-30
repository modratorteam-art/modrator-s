// Server function for the team's manual reply. Authenticated; RLS scopes all data to the caller's workspaces.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const submitManualReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(), body: z.string().max(4000),
    attachments: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(4).default([]),
  }).refine((v) => v.body.trim().length > 0 || v.attachments.length > 0, "الرد فارغ"))
  .handler(async ({ data, context }) => {
    if (data.attachments.length) {
      const c = (await context.supabase.from("conversations").select("workspace_id").eq("id", data.conversationId).maybeSingle()).data;
      if (!c) throw new Error("المحادثة غير موجودة");
      const prefix = `${c.workspace_id}/${data.conversationId}/`;
      if (data.attachments.some((a) => !a.path.startsWith(prefix) || a.path.includes(".."))) throw new Error("مرفق غير صالح");
    }
    const { manualReply } = await import("./manual-reply.server");
    return manualReply(context.supabase, context.userId, { ...data, body: data.body.trim() });
  });

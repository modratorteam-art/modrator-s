import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const workspaceInput = z.object({ workspaceId: z.string().uuid() });

export const searchConversations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(workspaceInput.extend({ query: z.string().trim().min(1).max(200) }))
  .handler(async ({ data, context }) => {
    const member = await context.supabase.rpc("is_workspace_member", {
      _ws: data.workspaceId,
      _user: context.userId,
    });
    if (member.error) throw member.error;
    if (!member.data) throw new Error("غير مصرح");
    const { searchConversationsByContent } = await import("./conversation-order.server");
    return searchConversationsByContent(context.supabase, data.workspaceId, data.query.trim());
  });

export const createOrderFromConversation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    workspaceInput.extend({
      conversationId: z.string().uuid(),
      allowDuplicate: z.boolean().optional().default(false),
    }),
  )
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (role.error) throw role.error;
    if (!role.data) throw new Error("غير مصرح");
    const [{ supabaseAdmin }, { createOrderFromConversationById }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./conversation-order.server"),
    ]);
    return createOrderFromConversationById({
      userDb: context.supabase,
      adminDb: supabaseAdmin,
      workspaceId: data.workspaceId,
      conversationId: data.conversationId,
      allowDuplicate: data.allowDuplicate,
      actorId: context.userId,
    });
  });

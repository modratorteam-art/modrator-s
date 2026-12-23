import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getWorkspaceArchitectureSnapshot } from "./architecture-mirror.server";

const input = z.object({ workspaceId: z.string().uuid() });

export const getArchitectureSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const member = await context.supabase.rpc("is_workspace_member", {
      _ws: data.workspaceId,
      _user: context.userId,
    });
    if (member.error || !member.data) throw new Error("لا تملك صلاحية الوصول لهذه المساحة");
    return getWorkspaceArchitectureSnapshot(context.supabase, data.workspaceId);
  });

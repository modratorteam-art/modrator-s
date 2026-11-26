import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ARCHITECTURE_VERSION, REPLY_STAGES } from "@/core/engine/architecture";

/** Latest stage definitions, saved prompts and schema version straight from the backend. */
export const getReplyArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ workspaceId: z.string().uuid(), system: z.string().min(1) }).parse(d))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from("reply_engine_prompts").select("stage, prompt, updated_at")
      .eq("workspace_id", data.workspaceId).eq("system", data.system as never);
    if (r.error) throw new Error(r.error.message);
    return { version: ARCHITECTURE_VERSION, fetchedAt: new Date().toISOString(), stages: REPLY_STAGES, prompts: r.data ?? [] };
  });

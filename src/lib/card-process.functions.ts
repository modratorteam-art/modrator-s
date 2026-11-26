import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CARD_ARCHITECTURE_VERSION, CARD_PROCESSING_STAGES } from "@/core/cards/architecture";

export const getCardProcessingArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), system: z.enum(["services", "ecommerce"]) }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from("card_processing_prompts").select("stage, prompt, updated_at")
      .eq("workspace_id", data.workspaceId).eq("system", data.system);
    if (r.error) throw new Error(r.error.message);
    return { version: CARD_ARCHITECTURE_VERSION, fetchedAt: new Date().toISOString(), stages: CARD_PROCESSING_STAGES, prompts: r.data ?? [] };
  });
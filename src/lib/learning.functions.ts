// Manual learning approval: one click saves the answer, lets the internal AI add a missing form field,
// sends the reply to the customer and resumes automatic replies.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const approveLearningCandidate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    draftId: z.string().uuid(),
    section: z.enum(["product", "variant", "customer", "order", "general"]),
    title: z.string().max(300), body: z.string().trim().min(1, "اكتب الرد قبل الاعتماد").max(4000),
    itemId: z.string().uuid().nullable().optional(), variantId: z.string().uuid().nullable().optional(),
    fieldId: z.string().uuid().nullable().optional(), choice: z.enum(["replace", "keep", "merge"]).nullable().optional(),
    conditions: z.string().trim().max(2000).nullable().optional(), resolution: z.string().trim().max(2000).nullable().optional(),
    dontText: z.string().trim().max(4000).nullable().optional(), itemIds: z.array(z.string().uuid()).max(200).nullable().optional(),
  }))
  .handler(async ({ data: input, context }) => {
    let data = input;
    const { learningPorts } = await import("./learning.server");
    const { runApproval } = await import("@/core/learning/approval");
    const ports = await learningPorts(context.supabase, context.userId, data.draftId);
    // The section is the AI's job, not the user's; the engine's own classification is the fallback.
    const { applySectionVerdict } = await import("@/core/learning");
    const ctx = await ports.load(data.draftId);
    const raw = ports.judgeSection ? await ports.judgeSection({ question: ctx.question, answer: data.body, itemName: ctx.itemName }) : null;
    data = { ...data, section: applySectionVerdict(raw, data.section, { itemId: !!data.itemId, variantId: !!data.variantId }) };
    return JSON.parse(JSON.stringify(await runApproval(ports, data)));
  });

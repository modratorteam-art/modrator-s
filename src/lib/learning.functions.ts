// Manual learning approval: one click saves the answer, lets the internal AI add a missing form field,
// sends the reply to the customer and resumes automatic replies.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { MAX_GUIDANCE_MEDIA } from "@/core/guidance/media";

/** Claims the draft (it leaves every list at once), answers the browser immediately and finishes the AI checks,
 *  saving and sending after the response; hosts without background support run it inline as before.
 *  The claim is always released afterwards, so a failed or conflicting approval puts the card back. */
async function inBackground(db: Parameters<typeof import("./learning.server").claimForApproval>[0], draftId: string, label: string, task: () => Promise<unknown>) {
  const { claimForApproval } = await import("./learning.server");
  const { deferOrRun } = await import("./background.server");
  const { getRequest } = await import("@tanstack/react-start/server");
  const release = await claimForApproval(db, draftId);
  let request: Request | null = null;
  try { request = getRequest(); } catch { request = null; }
  const r = await deferOrRun(request, label, async () => { try { return await task(); } finally { await release().catch(() => undefined); } });
  return r.deferred ? { status: "queued" as const } : JSON.parse(JSON.stringify(r.value));
}

const media = z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(MAX_GUIDANCE_MEDIA);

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
    media: media.nullable().optional(),
  }))
  .handler(async ({ data: input, context }) => {
    const { learningPorts } = await import("./learning.server");
    const { runApproval } = await import("@/core/learning/approval");
    // Validates the draft and the caller's role up front, so obvious refusals still reach the user directly.
    const ports = await learningPorts(context.supabase, context.userId, input.draftId);
    return inBackground(context.supabase, input.draftId, "learning.approve", async () => {
      // The section is the AI's job, not the user's; the engine's own classification is the fallback.
      const { applySectionVerdict } = await import("@/core/learning");
      const ctx = await ports.load(input.draftId);
      const raw = ports.judgeSection ? await ports.judgeSection({ question: ctx.question, answer: input.body, itemName: ctx.itemName }) : null;
      const data = { ...input, section: applySectionVerdict(raw, input.section, { itemId: !!input.itemId, variantId: !!input.variantId }) };
      return await runApproval(ports, data);
    });
  });

export const reuseGuidanceForCandidate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    draftId: z.string().uuid(), cardId: z.string().uuid(),
    edits: z.object({ description: z.string().trim().min(1, "الرد إلزامي").max(4000), dont_text: z.string().trim().max(4000), item_ids: z.array(z.string().uuid()).max(200), do_media: media.optional() }).nullable().optional(),
  }))
  .handler(async ({ data, context }) => {
    const { learningPorts } = await import("./learning.server");
    const { runReuse } = await import("@/core/learning/approval");
    const ports = await learningPorts(context.supabase, context.userId, data.draftId);
    return inBackground(context.supabase, data.draftId, "learning.reuse", () => runReuse(ports, data));
  });

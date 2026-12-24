import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isValidCardId } from "@/core/defined-cards/registry";
import {
  applyInstructionDistribution,
  createAiManualOrderFromText,
  distributeAndApplyMerchantInstructions,
  extractMerchantInstructions,
  listAssistantCatalogProducts,
  listAssistantCustomersWithPhones,
  previewInstructionDistribution,
} from "./defined-cards-assistant.server";

const manageInput = z.object({ workspaceId: z.string().uuid() });

async function verifyManageRole(db: any, workspaceId: string, userId: string) {
  const role = await db.rpc("has_workspace_role", {
    _ws: workspaceId,
    _user: userId,
    _roles: ["owner", "admin"],
  });
  if (role.error || !role.data) throw new Error("التعديل متاح للمالك والمدير فقط");
}

export const searchAssistantCustomers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(manageInput.extend({ search: z.string().max(120).optional() }))
  .handler(async ({ data, context }) => {
    await verifyManageRole(context.supabase, data.workspaceId, context.userId);
    return listAssistantCustomersWithPhones(context.supabase, data.workspaceId, data.search);
  });

export const listAssistantProducts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(manageInput)
  .handler(async ({ data, context }) => {
    await verifyManageRole(context.supabase, data.workspaceId, context.userId);
    return listAssistantCatalogProducts(context.supabase, data.workspaceId);
  });

export const previewDistributedInstructions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(manageInput.extend({ merchantText: z.string().trim().min(1).max(20000) }))
  .handler(async ({ data, context }) => {
    await verifyManageRole(context.supabase, data.workspaceId, context.userId);
    const plan = await extractMerchantInstructions(
      { workspace_id: data.workspaceId, system: null },
      data.merchantText,
    );
    return previewInstructionDistribution(context.supabase, data.workspaceId, plan);
  });

const commitInput = manageInput.extend({
  items: z
    .array(
      z.object({
        cardId: z.string().refine(isValidCardId, "معرّف البطاقة غير صالح"),
        rule: z.string().trim().min(5).max(1000),
      }),
    )
    .max(50),
});

export const commitDistributedInstructions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(commitInput)
  .handler(async ({ data, context }) => {
    await verifyManageRole(context.supabase, data.workspaceId, context.userId);
    return applyInstructionDistribution(context.supabase, data.workspaceId, data.items);
  });

export const distributeAndApplyInstructions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    manageInput.extend({
      merchantText: z.string().trim().min(1).max(20000),
      customerId: z.string().uuid().nullable().optional(),
      targetProductId: z.string().uuid().nullable().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await verifyManageRole(context.supabase, data.workspaceId, context.userId);
    if (data.customerId) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const result = await createAiManualOrderFromText({
        userDb: context.supabase,
        adminDb: supabaseAdmin,
        scope: { workspace_id: data.workspaceId, system: null },
        customerId: data.customerId,
        merchantText: data.merchantText,
        targetProductId: data.targetProductId ?? null,
      });
      return {
        updatedCards: [],
        skipped: [],
        summaryMessage: result.summaryMessage,
        shipping: {
          addedRegions: [],
          updatedRegions: [],
          defaultFeeUpdated: null,
          skippedShipping: [],
        },
        catalog: {
          updatedDescriptions: [],
          updatedProductPrices: [],
          createdVariants: [],
          updatedVariants: [],
          skippedCatalog: [],
        },
        rejectedRequests: [],
        createdOrder: result.createdOrder,
      };
    }
    return distributeAndApplyMerchantInstructions(
      context.supabase,
      { workspace_id: data.workspaceId, system: null },
      data.merchantText,
      { targetProductId: data.targetProductId ?? null },
    );
  });

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isValidCardId } from "@/core/defined-cards/registry";
import { type CardId } from "@/core/defined-cards/types";
import { getDefaultCardInstructions } from "@/core/defined-cards/defaults";
import { getOrSeedStoreCards, updateStoreCard } from "./defined-cards.server";

const wsInput = z.object({ workspaceId: z.string().uuid() });

async function verifyWorkspaceAccess(db: any, workspaceId: string, userId: string) {
  const member = await db.rpc("is_workspace_member", { _ws: workspaceId, _user: userId });
  if (member.error || !member.data) throw new Error("لا تملك صلاحية الوصول لهذه المساحة");
}

async function verifyWorkspaceManageRole(db: any, workspaceId: string, userId: string) {
  const role = await db.rpc("has_workspace_role", {
    _ws: workspaceId,
    _user: userId,
    _roles: ["owner", "admin"],
  });
  if (role.error || !role.data) throw new Error("التعديل متاح للمالك والمدير فقط");
}

export const getDefinedCards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput)
  .handler(async ({ data, context }) => {
    await verifyWorkspaceAccess(context.supabase, data.workspaceId, context.userId);
    return getOrSeedStoreCards(context.supabase, data.workspaceId);
  });

const updateCardInput = wsInput.extend({
  cardId: z.string(),
  instructions: z.string().min(1, "التوجيه لا يمكن أن يكون فارغاً").max(10000),
  examples: z.array(z.string().max(2000)).max(20),
  isActive: z.boolean(),
});

export const saveDefinedCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(updateCardInput)
  .handler(async ({ data, context }) => {
    await verifyWorkspaceManageRole(context.supabase, data.workspaceId, context.userId);
    if (!isValidCardId(data.cardId)) throw new Error("معرّف البطاقة غير صالح");
    return updateStoreCard(context.supabase, data.workspaceId, data.cardId as CardId, {
      instructions: data.instructions,
      examples: data.examples,
      isActive: data.isActive,
    });
  });

const resetCardInput = wsInput.extend({ cardId: z.string() });

export const resetDefinedCardToDefault = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(resetCardInput)
  .handler(async ({ data, context }) => {
    await verifyWorkspaceManageRole(context.supabase, data.workspaceId, context.userId);
    if (!isValidCardId(data.cardId)) throw new Error("معرّف البطاقة غير صالح");
    const defaults = getDefaultCardInstructions(data.cardId as CardId);
    return updateStoreCard(context.supabase, data.workspaceId, data.cardId as CardId, {
      instructions: defaults.instructions,
      examples: defaults.examples,
      isActive: true,
    });
  });

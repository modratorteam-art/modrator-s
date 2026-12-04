/* eslint-disable @typescript-eslint/no-explicit-any */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { guidanceCardInputSchema } from "@/core/guidance/types";
import { GUIDANCE_CAPABILITIES } from "@/core/guidance/capabilities";
import { extractGuidanceCards, normalizeGuidanceCards } from "./guidance.server";

const ws = z.object({ workspaceId: z.string().uuid() });
const id = z.string().uuid();
const canManage = async (db: any, workspaceId: string, userId: string) => {
  const r = await db.rpc("has_workspace_role", {
    _ws: workspaceId,
    _user: userId,
    _roles: ["owner", "admin"],
  });
  if (r.error || !r.data) throw new Error("تحتاج صلاحية مالك أو مدير لإدارة بطاقات التوجيه");
};

export const getGuidanceCards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const member = await db.rpc("is_workspace_member", {
      _ws: data.workspaceId,
      _user: context.userId,
    });
    if (member.error || !member.data) throw new Error("ليست لديك صلاحية على هذه المساحة");
    const r = await db
      .from("guidance_cards")
      .select("*")
      .eq("workspace_id", data.workspaceId)
      .order("priority", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(200);
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  });

export const getGuidanceCapabilities = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    const member = await (context.supabase as any).rpc("is_workspace_member", {
      _ws: data.workspaceId,
      _user: context.userId,
    });
    if (member.error || !member.data) throw new Error("ليست لديك صلاحية على هذه المساحة");
    return GUIDANCE_CAPABILITIES;
  });

export const createGuidanceCards = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ sourceText: z.string().trim().min(1).max(20000) }))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    await canManage(db, data.workspaceId, context.userId);
    const prompt = await db
      .from("guidance_prompts")
      .insert({
        workspace_id: data.workspaceId,
        source_text: data.sourceText,
        status: "processing",
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (prompt.error) throw new Error(prompt.error.message);
    try {
      const catalog = await db
        .from("catalog_items")
        .select("id,name")
        .eq("workspace_id", data.workspaceId)
        .eq("status", "active")
        .order("name")
        .limit(200);
      if (catalog.error) throw new Error(catalog.error.message);
      const cards = await extractGuidanceCards(
        { workspace_id: data.workspaceId, system: null },
        data.sourceText,
        `guidance:${prompt.data.id}`,
        catalog.data ?? [],
      );
      const productIds = [
        ...new Set(cards.map((c) => c.product_id).filter((x): x is string => !!x)),
      ];
      if (cards.some((c) => c.scope === "product" && !c.product_id))
        throw new Error("بطاقة المنتج تحتاج منتجًا مرتبطًا من نفس المساحة");
      if (productIds.length) {
        const products = await db
          .from("catalog_items")
          .select("id")
          .eq("workspace_id", data.workspaceId)
          .eq("status", "active")
          .in("id", productIds)
          .limit(50);
        if (products.error) throw new Error(products.error.message);
        if ((products.data ?? []).length !== productIds.length)
          throw new Error("المنتج المرتبط بالبطاقة غير موجود في هذه المساحة");
      }
      const rows = normalizeGuidanceCards(
        cards,
        data.workspaceId,
        prompt.data.id,
        context.userId,
      ).map(({ created_by, ...c }: any) => ({ ...c, created_by }));
      const inserted = await db.from("guidance_cards").insert(rows).select("*");
      if (inserted.error) throw new Error(inserted.error.message);
      await db
        .from("guidance_prompts")
        .update({ status: "completed" })
        .eq("id", prompt.data.id)
        .eq("workspace_id", data.workspaceId);
      return inserted.data ?? [];
    } catch (e) {
      await db
        .from("guidance_prompts")
        .update({
          status: "failed",
          error_message: e instanceof Error ? e.message.slice(0, 500) : "خطأ غير معروف",
        })
        .eq("id", prompt.data.id)
        .eq("workspace_id", data.workspaceId);
      throw e;
    }
  });

const edit = ws.extend({ id, patch: guidanceCardInputSchema.partial() });
export const updateGuidanceCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(edit)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    await canManage(db, data.workspaceId, context.userId);
    const patch = guidanceCardInputSchema.partial().parse(data.patch);
    const r = await db
      .from("guidance_cards")
      .update(patch)
      .eq("id", data.id)
      .eq("workspace_id", data.workspaceId)
      .select("*")
      .maybeSingle();
    if (r.error) throw new Error(r.error.message);
    if (!r.data) throw new Error("البطاقة غير موجودة");
    return r.data;
  });

export const deleteGuidanceCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ id }))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    await canManage(db, data.workspaceId, context.userId);
    const r = await db
      .from("guidance_cards")
      .delete()
      .eq("id", data.id)
      .eq("workspace_id", data.workspaceId)
      .select("id");
    if (r.error) throw new Error(r.error.message);
    if (!r.data?.length) throw new Error("البطاقة غير موجودة");
    return { ok: true };
  });

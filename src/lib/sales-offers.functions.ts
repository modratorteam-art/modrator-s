import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const wsInput = z.object({ workspaceId: z.string().uuid() });
const offerInput = wsInput.extend({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(120),
  details: z.string().max(2000).default(""),
  discountPercent: z.number().gt(0).max(90).nullable().optional(),
  active: z.boolean().default(true),
});

async function member(db: any, workspaceId: string, userId: string) {
  const r = await db.rpc("is_workspace_member", { _ws: workspaceId, _user: userId });
  if (r.error || !r.data) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
}
async function editor(db: any, workspaceId: string, userId: string) {
  await member(db, workspaceId, userId);
  const r = await db.rpc("has_workspace_role", {
    _ws: workspaceId,
    _user: userId,
    _roles: ["owner", "admin"],
  });
  if (r.error || !r.data) throw new Error("إدارة العروض متاحة للمالك والمدير فقط");
  const ws = await db.from("workspaces").select("system").eq("id", workspaceId).single();
  if (ws.error || !ws.data) throw new Error("تعذر الوصول للحساب");
  return ws.data.system;
}

export const getSalesOffers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput)
  .handler(async ({ data, context }) => {
    await member(context.supabase, data.workspaceId, context.userId);
    const r = await context.supabase
      .from("sales_offers")
      .select("id,title,details,discount_percent,active,created_at,updated_at")
      .eq("workspace_id", data.workspaceId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (r.error) throw new Error(r.error.message);
    return r.data ?? [];
  });

export const saveSalesOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(offerInput)
  .handler(async ({ data, context }) => {
    const system = await editor(context.supabase, data.workspaceId, context.userId);
    const row = {
      workspace_id: data.workspaceId,
      system,
      title: data.title,
      details: data.details,
      discount_percent: data.discountPercent ?? null,
      active: data.active,
    };
    const r = data.id
      ? await context.supabase
          .from("sales_offers")
          .update(row)
          .eq("id", data.id)
          .eq("workspace_id", data.workspaceId)
          .select("id,title,details,discount_percent,active,created_at,updated_at")
          .single()
      : await context.supabase
          .from("sales_offers")
          .insert(row)
          .select("id,title,details,discount_percent,active,created_at,updated_at")
          .single();
    if (r.error) throw new Error(r.error.message);
    return r.data;
  });

export const deleteSalesOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput.extend({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await editor(context.supabase, data.workspaceId, context.userId);
    const r = await context.supabase
      .from("sales_offers")
      .delete()
      .eq("workspace_id", data.workspaceId)
      .eq("id", data.id)
      .select("id")
      .single();
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });

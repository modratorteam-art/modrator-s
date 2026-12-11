import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

const scope = z.object({ workspaceId: z.string().uuid() });
export const getDafterMappings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scope.extend({ page: z.number().int().min(0).default(0), search: z.string().max(100).default("") }))
  .handler(async ({ data, context }) => {
    const workspace = await context.supabase.from("workspaces").select("system").eq("id", data.workspaceId).single();
    if (workspace.error) throw new Error("لا تملك صلاحية الوصول إلى مساحة العمل");
    let query = context.supabase.from("catalog_items").select("id,name", { count: "exact" }).eq("workspace_id", data.workspaceId).eq("system", workspace.data.system);
    if (data.search) query = query.ilike("name", `%${data.search.replace(/[%_\\]/g, "")}%`);
    const items = await query.order("name").order("id").range(data.page * 20, data.page * 20 + 19);
    if (items.error) throw new Error("تعذر تحميل المنتجات");
    const ids = items.data.map((item) => item.id);
    if (!ids.length) return { items: [], variants: [], mappings: [], total: items.count ?? 0 };
    const [variants, mappings] = await Promise.all([
      context.supabase.from("item_variants").select("id,item_id,name").eq("workspace_id", data.workspaceId).in("item_id", ids).order("sort_order").limit(1000),
      context.supabase.from("dafter_item_mappings").select("modrator_item_id,modrator_variant_id,dafter_product_id,dafter_variant_id").eq("workspace_id", data.workspaceId).in("modrator_item_id", ids).limit(1000),
    ]);
    if (variants.error || mappings.error) throw new Error("تعذر تحميل روابط المنتجات");
    if (variants.data.length === 1000 || mappings.data.length === 1000) throw new Error("ضيّق البحث لعرض جميع أصناف المنتجات");
    return { items: items.data, variants: variants.data, mappings: mappings.data, total: items.count ?? 0 };
  });

export const saveDafterMapping = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scope.extend({ itemId: z.string().uuid(), variantId: z.string().uuid().nullable(), productId: z.string().trim().min(1).max(200).nullable(), externalVariantId: z.string().trim().min(1).max(200).nullable() }))
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_workspace_role", { _ws: data.workspaceId, _user: context.userId, _roles: ["owner", "admin"] });
    if (role.error || !role.data) throw new Error("الربط متاح لمالك المساحة أو مديرها فقط");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Generated RPC argument types omit SQL nullability; null is part of this RPC's explicit contract.
    const args = { _workspace_id: data.workspaceId, _item_id: data.itemId, _variant_id: data.variantId, _product_id: data.productId, _external_variant_id: data.externalVariantId, _actor: context.userId };
    const result = await supabaseAdmin.rpc("save_dafter_item_mapping", args as unknown as Database["public"]["Functions"]["save_dafter_item_mapping"]["Args"]);
    if (result.error) throw new Error("تعذر حفظ الربط؛ تحقق من المنتج والصنف ومعرّفات دفتر");
    return { id: result.data };
  });

export const backfillDafterOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scope.extend({ limit: z.number().int().min(1).max(500).default(100) }))
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_workspace_role", { _ws: data.workspaceId, _user: context.userId, _roles: ["owner", "admin"] });
    if (role.error || !role.data) throw new Error("تجهيز الطلبات متاح لمالك المساحة أو مديرها فقط");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("backfill_dafter_order_events", { _workspace_id: data.workspaceId, _limit: data.limit, _actor: context.userId });
    if (result.error) throw new Error("تعذر تجهيز الطلبات القديمة؛ تأكد من وجود ربط دفتر نشط ومفوّض");
    return { captured: result.data };
  });
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const syncOrderWithDafter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), orderId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { data: isMember, error: memberError } = await context.supabase.rpc(
      "is_workspace_member",
      {
        _ws: data.workspaceId,
        _user: context.userId,
      },
    );
    if (memberError || !isMember) throw new Error("لا تملك صلاحية الوصول إلى مساحة العمل");

    const { data: order, error } = await context.supabase
      .from("orders")
      .select("id,status")
      .eq("id", data.orderId)
      .eq("workspace_id", data.workspaceId)
      .maybeSingle();
    if (error || !order) throw new Error("الطلب غير موجود أو لا تملك صلاحية مزامنته");

    const event = order.status === "cancelled" ? "order.cancelled" : "order.updated";
    const { dispatchOrderToDafter } = await import("./dafter-sync.server");
    try {
      return await dispatchOrderToDafter(order.id, event);
    } finally {
      // A failed order must not prevent other due events from being processed.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { runEventMaintenance } = await import("./maintenance.server");
      await runEventMaintenance(supabaseAdmin).catch(() => null);
    }
  });

export const flushDafterProductOutbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { data: isMember, error: memberError } = await context.supabase.rpc(
      "is_workspace_member",
      {
        _ws: data.workspaceId,
        _user: context.userId,
      },
    );
    if (memberError || !isMember) throw new Error("لا تملك صلاحية الوصول إلى مساحة العمل");

    const [{ supabaseAdmin }, { processDafterProductOutboxBatch }] = await Promise.all([
      import("@/integrations/supabase/client.server"),
      import("./dafter-product-sync.server"),
    ]);
    return await processDafterProductOutboxBatch(supabaseAdmin, 25);
  });

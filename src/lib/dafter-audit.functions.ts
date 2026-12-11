import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertWorkspaceAdmin, listInbound, listOutbox, retryOutboxEvent } from "./dafter-audit.server";

const ws = z.object({ workspaceId: z.string().uuid() });

export const getDafterOutboxMonitoring = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await assertWorkspaceAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return listOutbox(supabaseAdmin, data.workspaceId);
  });

export const getDafterInboundAuditLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await assertWorkspaceAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return listInbound(supabaseAdmin, data.workspaceId);
  });

export const retryQuarantinedOutboxEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ eventId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await assertWorkspaceAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await retryOutboxEvent(supabaseAdmin, data.workspaceId, data.eventId);
    // Drain right away so the event is sent without waiting for the next webhook or sweep.
    const { runEventMaintenance } = await import("./maintenance.server");
    await runEventMaintenance(supabaseAdmin).catch(() => null);
    return result;
  });

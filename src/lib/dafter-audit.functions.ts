import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertWorkspaceAdmin, listInbound, listOutbox, retryAllPendingDafterEvents, retryOutboxEvent } from "./dafter-audit.server";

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

export const retryAllDafterOutboxEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await assertWorkspaceAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const requeued = await retryAllPendingDafterEvents(supabaseAdmin, data.workspaceId);
    const { runEventMaintenance } = await import("./maintenance.server");
    const result = await runEventMaintenance(supabaseAdmin, { force: true });
    const dafter = result && typeof result === "object" && "dafter" in result
      ? (result as { dafter?: unknown }).dafter : null;
    const counts = dafter && typeof dafter === "object" ? dafter as Record<string, unknown> : {};
    const count = (value: unknown) => typeof value === "number" ? value : 0;
    return {
      requeued,
      claimed: count(counts["claimed"]),
      sent: count(counts["sent"]),
      failed: count(counts["failed"]),
    };
  });

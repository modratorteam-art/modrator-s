import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  assertWorkspaceAdmin,
  listInbound,
  listOutbox,
  retryAllPendingDafterEvents,
  retryOutboxEvent,
} from "./dafter-audit.server";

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
    const [{ runEventMaintenance }, { processDafterOutboxBatch }] = await Promise.all([
      import("./maintenance.server"),
      import("./dafter-sync.server"),
    ]);
    let totalClaimed = 0;
    let totalSent = 0;
    let totalFailed = 0;
    let lastClaimed = 0;
    let lastSent = 0;
    const count = (value: unknown) => (typeof value === "number" ? value : 0);

    for (let cycle = 1; cycle <= 5; cycle += 1) {
      if (cycle > 1 && !(lastClaimed > 0 && lastSent > 0)) break;
      try {
        const result =
          cycle === 1
            ? await runEventMaintenance(supabaseAdmin, { force: true })
            : await processDafterOutboxBatch(supabaseAdmin, 25);
        const dafter =
          cycle === 1 && result && typeof result === "object" && "dafter" in result
            ? result.dafter
            : result;
        const counts =
          dafter && typeof dafter === "object" ? (dafter as Record<string, unknown>) : {};
        lastClaimed = count(counts["claimed"]);
        lastSent = count(counts["sent"]);
        totalClaimed += lastClaimed;
        totalSent += lastSent;
        totalFailed += count(counts["failed"]);
      } catch (error) {
        console.error("Dafter outbox drain cycle failed", error);
        break;
      }
    }

    return {
      requeued,
      claimed: totalClaimed,
      sent: totalSent,
      failed: totalFailed,
    };
  });

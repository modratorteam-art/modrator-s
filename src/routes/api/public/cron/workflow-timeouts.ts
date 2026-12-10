// Scheduled callback: an external scheduler POSTs here (header x-cron-secret) to run maintenance (webhook recovery, send retries, idle auto-close, pixel events).
import { createFileRoute } from "@tanstack/react-router";

async function safeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const u = new Uint8Array(x),
    v = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < u.length; i++) d |= (u[i] ?? 0) ^ (v[i] ?? 0);
  return d === 0;
}

export async function handleMaintenance(request: Request): Promise<Response> {
        const secret = process.env["CRON_SECRET"];
        if (!secret) return new Response("not configured", { status: 503 });
        const authorization = request.headers.get("authorization");
        const got = authorization?.startsWith("Bearer ")
          ? authorization.slice(7)
          : request.headers.get("x-cron-secret") ?? "";
        if (!got || !(await safeEqual(got, secret)))
          return new Response("forbidden", { status: 403 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        try {
          // Maintenance lives here, never on the webhook path: due webhook rows, send retries, idle auto-close.
          const { recoverDue } = await import("@/lib/channels.server");
          const rec = await recoverDue(supabaseAdmin, 25).catch((e) => {
            console.error("recovery sweep failed", e instanceof Error ? e.message : e);
            return null;
          });
          const { dispatchPixelEvents } = await import("@/lib/pixel.server");
          const pixel = await dispatchPixelEvents(supabaseAdmin, { limit: 100 }).catch((e) => {
            console.error("pixel sweep failed", e instanceof Error ? e.message : e);
            return null;
          });
          const { processDafterOutboxBatch } = await import("@/lib/dafter-sync.server");
          const dafter = await processDafterOutboxBatch(supabaseAdmin, 25).catch((e) => {
            console.error("Dafter outbox sweep failed", e instanceof Error ? e.message : e);
            return null;
          });
          return Response.json({
            checkedAt: new Date().toISOString(),
            recovered: rec,
            pixel,
            dafter,
          });
        } catch (e) {
          console.error("maintenance sweep failed", e instanceof Error ? e.message : e);
          return new Response("error", { status: 500 });
        }
}

export const Route = createFileRoute("/api/public/cron/workflow-timeouts")({
  server: { handlers: {
    GET: ({ request }) => handleMaintenance(request),
    POST: ({ request }) => handleMaintenance(request),
  } },
});

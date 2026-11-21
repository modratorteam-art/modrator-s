// Scheduled callback: an external scheduler POSTs here (header x-cron-secret) to fire due workflow wait timeouts.
import { createFileRoute } from "@tanstack/react-router";

async function safeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i]! ^ v[i]!;
  return d === 0;
}

export const Route = createFileRoute("/api/public/cron/workflow-timeouts")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["CRON_SECRET"];
        if (!secret) return new Response("not configured", { status: 503 });
        const got = request.headers.get("x-cron-secret") ?? "";
        if (!got || !(await safeEqual(got, secret))) return new Response("forbidden", { status: 403 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { runDueTimeouts } = await import("@/lib/engine.server");
        const { lovableIntentProvider } = await import("@/core/ai/lovable.server");
        try {
          const r = await runDueTimeouts(supabaseAdmin, null, lovableIntentProvider, { limit: 100, source: "scheduler" });
          // Maintenance lives here, never on the webhook path: due webhook rows, send retries, idle auto-close.
          const { recoverDue } = await import("@/lib/channels.server");
          const rec = await recoverDue(supabaseAdmin, 25).catch((e) => { console.error("recovery sweep failed", e instanceof Error ? e.message : e); return null; });
          const { dispatchPixelEvents } = await import("@/lib/pixel.server");
          const pixel = await dispatchPixelEvents(supabaseAdmin, { limit: 100 }).catch((e) => { console.error("pixel sweep failed", e instanceof Error ? e.message : e); return null; });
          const { reviewAllHeld, billedReviewStep } = await import("@/lib/knowledge-gap-review.server");
          const review = await reviewAllHeld(supabaseAdmin, billedReviewStep).catch((e) => { console.error("held review sweep failed", e instanceof Error ? e.message : e); return null; });
          return Response.json({ review, checkedAt: r.checkedAt, checked: r.checked, due: r.due, fired: r.fired, skipped: r.skipped, errors: r.errors.length, recovered: rec, pixel });
        } catch (e) {
          console.error("timeout sweep failed", e instanceof Error ? e.message : e);
          return new Response("error", { status: 500 });
        }
      },
    },
  },
});

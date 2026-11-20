// Scheduled callback (every 12h via pg_cron + pg_net): POST with header x-cron-secret.
// Accepted secrets: LOVABLE_CRON_SECRET or CRON_SECRET env (backward compatible), or the DB-vault token used by pg_cron.
import { createFileRoute } from "@tanstack/react-router";

async function safeEqual(a: string, b: string) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i]! ^ v[i]!;
  return d === 0;
}

export const Route = createFileRoute("/api/public/pricing/sync")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const got = request.headers.get("x-cron-secret") ?? "";
        if (!got || got.length > 200) return new Response("forbidden", { status: 403 });
        const envs = [process.env["LOVABLE_CRON_SECRET"], process.env["CRON_SECRET"]].filter((s): s is string => !!s);
        let ok = false;
        for (const s of envs) if (await safeEqual(got, s)) ok = true;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        if (!ok) {
          const v = await supabaseAdmin.rpc("verify_pricing_cron_token", { _token: got });
          ok = v.data === true;
        }
        if (!ok) return new Response("forbidden", { status: 403 });
        const { runPricingSync } = await import("@/lib/pricing-sync.server");
        try {
          const r = await runPricingSync(supabaseAdmin, "scheduler");
          return Response.json({ status: r.status, staleReleased: r.staleReleased });
        } catch (e) {
          console.error("pricing sync failed", e instanceof Error ? e.message : e);
          return new Response("error", { status: 500 });
        }
      },
    },
  },
});

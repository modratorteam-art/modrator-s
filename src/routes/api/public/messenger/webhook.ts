// Facebook Messenger webhook. GET = Meta verification handshake; POST = signed events.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/messenger/webhook")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { metaSecret } = await import("@/lib/meta.server");
        const expected = await metaSecret(supabaseAdmin, "verifyToken");
        if (!expected) return new Response("not configured", { status: 503 });
        if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === expected)
          return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
        return new Response("forbidden", { status: 403 });
      },
      POST: async ({ request }) => {
        const { supabaseAdmin: adminDb } = await import("@/integrations/supabase/client.server");
        const { metaSecret } = await import("@/lib/meta.server");
        const secret = await metaSecret(adminDb, "appSecret");
        if (!secret) return new Response("not configured", { status: 503 });
        const raw = await request.text();
        if (raw.length > 1_000_000) return new Response("too large", { status: 413 });
        const { verifyMetaSignature, parseMessengerPayload } = await import("@/core/channels");
        if (!(await verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), secret)))
          return new Response("invalid signature", { status: 401 });
        let payload: unknown;
        try { payload = JSON.parse(raw); } catch { return new Response("invalid json", { status: 400 }); }
        const { deliveryKey: msgKey } = parseMessengerPayload(payload);
        const { parseFeedComments, commentDeliveryKey } = await import("@/core/channels/comments");
        const deliveryKey = [msgKey, commentDeliveryKey(parseFeedComments(payload))].filter(Boolean).join("|");
        // Meta has no delivery id header: dedupe on the message ids contained, else on the body hash.
        const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, "0")).join("");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { storeWebhook, processWebhookRow } = await import("@/lib/channels.server");
        const { afterResponse, metric } = await import("@/lib/background.server");
        const t0 = Date.now();
        try {
          const row = await storeWebhook(supabaseAdmin, { channel: "messenger", deliveryId: deliveryKey ? deliveryKey.slice(0, 500) : `h:${hash}`, event: "messenger.page", payload });
          // Durably stored first; processing runs after the ACK. Failures stay pending and the scheduled recovery retries them.
          if (row.status === "pending") await afterResponse(request, "messenger.process", async () => { await processWebhookRow(supabaseAdmin, row.id); const { runEventMaintenance } = await import("@/lib/maintenance.server"); await runEventMaintenance(supabaseAdmin); });
          metric("webhook.ack", { channel: "messenger", ms: Date.now() - t0 });
        } catch (e) {
          console.error("messenger webhook store failed", e instanceof Error ? e.message : e);
          return new Response("storage error", { status: 500 });
        }
        // Stored durably (and retried by recovery if processing failed) → acknowledge so Meta doesn't disable the webhook.
        return new Response("ok", { status: 200 });
      },
    },
  },
});

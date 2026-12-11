// WhatsApp webhook. Two signed sources share this URL:
//  1) Meta directly (numbers linked by Embedded Signup) — X-Hub-Signature-256 with the App Secret.
//  2) Lovable connector gateway (legacy single number) — signed with WHATSAPP_API_KEY.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/whatsapp/webhook")({
  server: {
    handlers: {
      // Verification handshake (verify token from /admin/meta, env fallback).
      GET: async ({ request }) => {
        const u = new URL(request.url);
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { metaSecret } = await import("@/lib/meta.server");
        const expected = await metaSecret(supabaseAdmin, "waVerify");
        if (!expected) return new Response("not configured", { status: 503 });
        if (u.searchParams.get("hub.mode") === "subscribe" && u.searchParams.get("hub.verify_token") === expected)
          return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
        return new Response("forbidden", { status: 403 });
      },
      POST: async ({ request }) => {
        const metaSig = request.headers.get("x-hub-signature-256");
        // Reject unidentified callers before loading credentials. An unsigned
        // request is unauthorized, not a missing legacy-connector configuration.
        if (!metaSig && (!request.headers.get("x-lovable-delivery")?.trim() || !request.headers.get("x-lovable-event")?.trim())) {
          return new Response("invalid signature", { status: 401 });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        let payload: any;
        let deliveryId: string | null;
        let event: string | null;
        if (metaSig) {
          const raw = await request.text();
          if (raw.length > 4 * 1024 * 1024) return new Response("too large", { status: 413 });
          const { metaSecret, verifyMetaSignature } = await import("@/lib/meta.server");
          const appSecret = await metaSecret(supabaseAdmin, "appSecret");
          if (!appSecret) return new Response("not configured", { status: 503 });
          if (!(await verifyMetaSignature(raw, metaSig, appSecret))) return new Response("invalid signature", { status: 401 });
          try { payload = JSON.parse(raw); } catch { return new Response("bad json", { status: 400 }); }
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw)));
          deliveryId = "meta:" + [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
          const field = String(payload?.entry?.[0]?.changes?.[0]?.field ?? "unknown");
          const v = payload?.entry?.[0]?.changes?.[0]?.value ?? {};
          event = field === "messages" ? (v.messages?.length ? "whatsapp.message" : v.statuses?.length ? "whatsapp.status" : "whatsapp.messages") : `whatsapp.${field}`;
        } else {
          const secret = process.env["WHATSAPP_API_KEY"];
          if (!secret) return new Response("not configured", { status: 503 });
          const { verifyWebhookRequest } = await import("@lovable.dev/webhooks-js");
          try {
            payload = (await verifyWebhookRequest({ req: request, secret, maxBodyBytes: 4 * 1024 * 1024 })).payload;
          } catch {
            return new Response("invalid signature", { status: 401 });
          }
          deliveryId = request.headers.get("x-lovable-delivery");
          event = request.headers.get("x-lovable-event");
        }
        if (!deliveryId || !event) return new Response("missing headers", { status: 400 });
        const { storeWebhook, processWebhookRow, ingestEchoes, handleWaAccountUpdate } = await import("@/lib/channels.server");
        const { afterResponse, metric } = await import("@/lib/background.server");
        const t0 = Date.now();
        let row;
        try {
          row = await storeWebhook(supabaseAdmin, { channel: "whatsapp", deliveryId, event, payload });
        } catch (e) {
          console.error("whatsapp webhook store failed", e instanceof Error ? e.message : e);
          return new Response("storage error", { status: 500 });
        }
        if (row.status === "pending" && (event === "whatsapp.message" || event === "whatsapp.status")) {
          // Stored durably; processing runs after the ACK and the scheduled recovery retries failures.
          await afterResponse(request, "whatsapp.process", async () => { await processWebhookRow(supabaseAdmin, row.id); const { runEventMaintenance } = await import("@/lib/maintenance.server"); await runEventMaintenance(supabaseAdmin); });
        } else if (row.status === "pending") {
          try {
            if (event === "whatsapp.smb_message_echoes") await ingestEchoes(supabaseAdmin, payload);
            if (event === "whatsapp.account_update") await handleWaAccountUpdate(supabaseAdmin, payload);
          } catch (e) {
            console.error("whatsapp side-event failed", e instanceof Error ? e.message : e);
            return new Response("processing failed", { status: 500 });
          }
          // history / contacts / other fields stay stored as raw records (no AI action).
          await supabaseAdmin.from("channel_webhook_events").update({ status: "ignored", processed_at: new Date().toISOString() }).eq("id", row.id);
        }
        metric("webhook.ack", { channel: "whatsapp", ms: Date.now() - t0 });
        return new Response("ok", { status: 200 });
      },
    },
  },
});

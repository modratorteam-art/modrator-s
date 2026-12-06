import { createFileRoute } from "@tanstack/react-router";
import {
  mapDafterStatus,
  parseDafterInboundWebhookPayload,
} from "@/core/integrations/dafter/mapper";
import { verifyDafterSignature } from "@/core/integrations/dafter/signature";
import { getOrGenerateDafterWebhookSecret } from "@/lib/dafter-config.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const json = (value: unknown, status: number) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function handleDafterWebhook(request: Request): Promise<Response> {
  const signature = request.headers.get("x-modrator-signature");
  if (!signature) return json({ error: "invalid signature" }, 401);
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) return json({ error: "payload too large" }, 413);

  let secret: string;
  try {
    secret = await getOrGenerateDafterWebhookSecret();
  } catch (error) {
    console.error(
      "Dafter webhook secret unavailable",
      error instanceof Error ? error.message : String(error),
    );
    return json({ error: "signature verification unavailable" }, 503);
  }
  if (!(await verifyDafterSignature(rawBody, signature, secret))) {
    return json({ error: "invalid signature" }, 401);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  let payload;
  try {
    payload = parseDafterInboundWebhookPayload(parsed);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "invalid payload" }, 400);
  }
  const mapped = mapDafterStatus(payload.status, payload.dafter_status);
  if (!mapped) return json({ error: "unsupported status mapping" }, 400);

  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawBody)),
  );
  const payloadHash = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  // Dafter tables are already deployed but are not yet present in the checked-in generated Database type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const { data: duplicate, error: duplicateError } = await db
    .from("dafter_inbound_events")
    .select("id,order_id")
    .eq("payload_hash", payloadHash)
    .maybeSingle();
  if (duplicateError) return json({ error: "failed to check duplicate event" }, 500);
  if (duplicate) return json({ ok: true, order_id: duplicate.order_id }, 200);

  let query = db.from("orders").select("id,workspace_id");
  if (uuidPattern.test(payload.modrator_order_id)) {
    query = query.eq("id", payload.modrator_order_id);
  } else {
    query = query.eq("reference", payload.modrator_order_id);
  }
  const { data: order, error: orderError } = await query.maybeSingle();
  if (orderError) return json({ error: "failed to match order" }, 500);
  if (!order) return json({ error: "order not found" }, 404);

  const { data: updated, error: updateError } = await db
    .from("orders")
    .update({
      status: mapped.status,
      dafter_status: mapped.dafter_status,
      collected_amount: payload.collected_amount,
      dafter_occurred_at: payload.occurred_at,
      status_source: "dafter",
      status_updated_at: payload.occurred_at,
    })
    .eq("id", order.id)
    .select("id")
    .maybeSingle();
  if (updateError || !updated) return json({ error: "failed to update order" }, 500);

  const { error: eventError } = await db.from("dafter_inbound_events").insert({
    order_id: order.id,
    event_type: payload.event_type,
    status: mapped.status,
    dafter_status: mapped.dafter_status,
    collected_amount: payload.collected_amount,
    occurred_at: payload.occurred_at,
    payload_hash: payloadHash,
  });
  if (eventError) {
    console.error("Dafter inbound event log failed", eventError.message);
    return json({ error: "order updated but event logging failed" }, 500);
  }
  return json({ ok: true, order_id: order.id }, 200);
}

export const Route = createFileRoute("/api/public/integrations/dafter/webhook")({
  server: { handlers: { POST: ({ request }) => handleDafterWebhook(request) } },
});

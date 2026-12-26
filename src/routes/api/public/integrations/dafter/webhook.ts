import { createFileRoute } from "@tanstack/react-router";
import {
  DafterPayloadValidationError,
  mapDafterStatus,
  parseDafterInboundWebhookPayload,
} from "@/core/integrations/dafter/mapper";
import { verifyDafterWebhook } from "@/lib/dafter-webhook-auth.server";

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

  const verdict = await verifyDafterWebhook(
    rawBody,
    signature,
    request.headers.get("x-dafter-installation-id"),
  );
  if (verdict === "unavailable") {
    console.error("Dafter webhook secret unavailable");
    return json({ error: "signature verification unavailable" }, 503);
  }
  if (verdict !== "verified") return json({ error: "invalid signature" }, 401);

  // All calls to this helper happen only after the request signature has been verified.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const recordFailedUpdate = async (rawOrderId: unknown, errorMessage: string, rawPayload?: unknown) => {
    if (typeof rawOrderId !== "string" || !rawOrderId.trim() || rawOrderId.trim().length > 200) return;
    try {
      let orderQuery = db.from("orders").select("id,workspace_id");
      orderQuery = uuidPattern.test(rawOrderId.trim())
        ? orderQuery.eq("id", rawOrderId.trim())
        : orderQuery.eq("reference", rawOrderId.trim());
      const { data: matched, error: lookupError } = await orderQuery.maybeSingle();
      if (lookupError || !matched) return;
      const body = rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload)
        ? rawPayload as Record<string, unknown> : {};
      const headerInstallation = request.headers.get("x-dafter-installation-id");
      if (body["installation_id"] != null && headerInstallation != null && body["installation_id"] !== headerInstallation) return;
      const suppliedInstallation = body["installation_id"] ?? headerInstallation;
      if (suppliedInstallation != null) {
        if (typeof suppliedInstallation !== "string" || !uuidPattern.test(suppliedInstallation)) return;
        const { data: installation, error } = await db.from("dafter_workspace_installations")
          .select("id").eq("id", suppliedInstallation).eq("workspace_id", matched.workspace_id)
          .eq("status", "active").maybeSingle();
        if (error || !installation) return;
      }
      const recorded = await db.rpc("record_order_sync_status", {
        p_order_id: matched.id, p_status: "update_failed", p_app: "Dafter",
        p_occurred_at: new Date().toISOString(), p_error: errorMessage,
      });
      if (recorded.error) console.error("Dafter failed-update status recording failed", recorded.error.code ?? "unknown");
    } catch (error) {
      console.error("Dafter failed-update status recording failed", error instanceof Error ? error.message : "unknown");
    }
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  const rawOrderId = parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)["modrator_order_id"] : undefined;
  let payload;
  try {
    payload = parseDafterInboundWebhookPayload(parsed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid payload";
    const missingFields = error instanceof DafterPayloadValidationError ? error.missingFields : [];
    await recordFailedUpdate(rawOrderId, message, parsed);
    return json(
      missingFields.length > 0 ? { error: message, missing_fields: missingFields } : { error: message },
      400,
    );
  }
  const hasStatus = payload.status != null || payload.dafter_status != null;
  const mapped = mapDafterStatus(payload.status, payload.dafter_status);
  if (hasStatus && !mapped) {
    await recordFailedUpdate(payload.modrator_order_id, "unsupported status mapping", parsed);
    return json({ error: "unsupported status mapping", missing_fields: ["status", "dafter_status"] }, 400);
  }

  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawBody)),
  );
  const payloadHash = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  let query = db.from("orders").select("id,workspace_id");
  if (uuidPattern.test(payload.modrator_order_id)) {
    query = query.eq("id", payload.modrator_order_id);
  } else {
    query = query.eq("reference", payload.modrator_order_id);
  }
  const { data: order, error: orderError } = await query.maybeSingle();
  if (orderError) return json({ error: "failed to match order" }, 500);
  if (!order) return json({ error: "order not found" }, 404);

  const headerInstallation = request.headers.get("x-dafter-installation-id");
  if (payload.installation_id && headerInstallation && payload.installation_id !== headerInstallation)
    return json({ error: "installation identity mismatch" }, 403);
  const headerKey = request.headers.get("idempotency-key");
  if (headerKey && headerKey !== payload.idempotency_key)
    return json({ error: "idempotency identity mismatch" }, 400);
  const installationId = payload.installation_id ?? headerInstallation;
  if (installationId !== null) {
    if (!uuidPattern.test(installationId)) return json({ error: "invalid installation identity" }, 400);
    const { data: installation, error } = await db.from("dafter_workspace_installations")
      .select("id").eq("id", installationId).eq("workspace_id", order.workspace_id)
      .eq("status", "active").maybeSingle();
    if (error) return json({ error: "installation verification unavailable" }, 503);
    if (!installation) return json({ error: "installation does not match order workspace" }, 403);
  }

  const { data: applied, error: applyError } = await db.rpc("apply_dafter_order_event_v3", {
    p_order_id: order.id,
    p_status: mapped?.status ?? null,
    p_dafter_status: mapped?.dafter_status ?? null,
    p_collected_amount: payload.collected_amount,
    p_occurred_at: payload.occurred_at,
    p_payload_hash: payloadHash,
    p_raw_payload: parsed,
  });
  if (applyError) {
    await recordFailedUpdate(payload.modrator_order_id, applyError.message ?? "failed to apply order update", parsed);
    if (applyError.code === "P0002") return json({ error: "order not found" }, 404);
    if (applyError.code === "42501")
      return json({ error: "Dafter installation is not active" }, 403);
    console.error("Dafter order update RPC failed", applyError.code ?? "unknown");
    return json({ error: "failed to apply order update" }, 500);
  }
  // Trigger: an inbound Dafter change drains our pending outbound events right away.
  const { afterResponse } = await import("@/lib/background.server");
  const { runEventMaintenance } = await import("@/lib/maintenance.server");
  await afterResponse(request, "dafter.maintenance", () => runEventMaintenance(supabaseAdmin));
  return json({ ok: true, order_id: order.id, duplicate: applied?.duplicate === true,
    ...(typeof applied?.updated === "boolean" ? { updated: applied.updated } : {}),
    ...(applied?.reason ? { reason: applied.reason } : {}),
  }, 200);
}

export const Route = createFileRoute("/api/public/integrations/dafter/webhook")({
  server: { handlers: { POST: ({ request }) => handleDafterWebhook(request) } },
});

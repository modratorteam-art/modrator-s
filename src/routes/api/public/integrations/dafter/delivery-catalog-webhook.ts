import { createFileRoute } from "@tanstack/react-router";
import { parseDafterDeliveryCatalogEvent } from "@/core/integrations/dafter/delivery-catalog";
import { verifyDafterSignature } from "@/core/integrations/dafter/signature";
import { getConfiguredDafterWebhookSecret } from "@/lib/dafter-config.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const json = (body: Record<string, unknown>, status: number) =>
  Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });

function sha256Hex(value: string): Promise<string> {
  return crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(value))
    .then((bytes) =>
      [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
    );
}

export async function handleDafterDeliveryCatalogWebhook(request: Request): Promise<Response> {
  // Open by default: the signature, the active installation and the granted scope below are the
  // real gate, so no manual setting is needed. Only an explicit "false" closes the endpoint.
  if (process.env["DAFTER_DELIVERY_CATALOG_WEBHOOK_ENABLED"] === "false") {
    return json({ error: "delivery catalog webhook is not enabled" }, 503);
  }

  const rawBody = await request.text();
  if (rawBody.length > 256_000) return json({ error: "payload too large" }, 413);
  const signature = request.headers.get("x-modrator-signature");
  if (!signature) return json({ error: "invalid signature" }, 401);

  let secret: string;
  try {
    secret = await getConfiguredDafterWebhookSecret();
  } catch {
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

  let event;
  try {
    event = parseDafterDeliveryCatalogEvent(parsed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "invalid_payload";
    return json({ error: reason }, 400);
  }
  if (request.headers.get("idempotency-key") !== event.idempotency_key) {
    return json({ error: "idempotency key mismatch" }, 400);
  }

  const body = parsed as Record<string, unknown>;
  const { data: installation, error: installationError } = await supabaseAdmin
    .from("dafter_workspace_installations" as never)
    .select("id,workspace_id,status,user_id" as never)
    .eq("id" as never, event.installation_id as never)
    .maybeSingle();
  if (installationError) return json({ error: "installation lookup failed" }, 500);
  if (!installation || (installation as { status?: string }).status !== "active") {
    return json({ error: "installation not found or inactive" }, 404);
  }
  const bound = installation as {
    id: string;
    workspace_id: string;
    status: string;
    user_id: string;
  };
  const { data: connection, error: connectionError } = await supabaseAdmin
    .from("oauth_connections")
    .select("status,scopes")
    .eq("user_id", bound.user_id)
    .eq("provider", "dafter")
    .maybeSingle();
  if (connectionError) return json({ error: "OAuth authorization lookup failed" }, 500);
  if (
    connection?.status !== "connected" ||
    !(connection.scopes as string[] | null)?.includes("delivery_catalog:read")
  ) {
    return json({ error: "delivery catalog authorization is not active" }, 403);
  }

  const { data: result, error } = await supabaseAdmin.rpc(
    "apply_dafter_delivery_catalog_event" as never,
    {
      p_workspace_id: bound.workspace_id,
      p_installation_id: bound.id,
      p_event_id: event.event_id,
      p_idempotency_key: event.idempotency_key,
      p_event_type: event.event_type,
      p_payload_hash: await sha256Hex(rawBody),
      p_payload: body,
    } as never,
  );
  if (error) {
    if (error.message.includes("installation_not_active")) {
      return json({ error: "installation not found or inactive" }, 404);
    }
    console.error("Dafter delivery catalog event failed", error.code ?? "unknown");
    return json({ error: "event processing failed" }, 500);
  }
  const outcome = result as {
    accepted?: boolean;
    duplicate?: boolean;
    applied?: boolean;
    reason?: string | null;
  } | null;
  if (!outcome?.accepted) return json({ error: "event processing failed" }, 500);
  if (outcome.reason === "stale_version") {
    return json({ accepted: true, applied: false, reason: "stale_version" }, 409);
  }
  const { afterResponse } = await import("@/lib/background.server");
  const { runEventMaintenance } = await import("@/lib/maintenance.server");
  await afterResponse(request, "dafter.maintenance", () => runEventMaintenance(supabaseAdmin));
  return json(
    {
      accepted: true,
      duplicate: outcome.duplicate === true,
      applied: outcome.applied === true,
    },
    200,
  );
}

export const Route = createFileRoute("/api/public/integrations/dafter/delivery-catalog-webhook")({
  server: { handlers: { POST: ({ request }) => handleDafterDeliveryCatalogWebhook(request) } },
});

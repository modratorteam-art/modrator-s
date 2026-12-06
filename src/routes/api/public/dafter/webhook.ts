import { createHash } from "node:crypto";
import { createFileRoute } from "@tanstack/react-router";
import type { Json } from "@/integrations/supabase/types";
import { verifyDafterSignature } from "@/lib/dafter-sync.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUS_MAP: Record<string, string> = {
  in_delivery: "assigned",
  delivered: "delivered",
  partially_delivered: "returned_partial",
  returned: "returned_full",
  cancelled: "cancelled",
};

function validPayload(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as Record<string, unknown>;
  if (
    p["event_type"] !== "order.status_changed" ||
    typeof p["modrator_order_id"] !== "string" ||
    !UUID.test(p["modrator_order_id"])
  )
    return false;
  if (typeof p["status"] !== "string" || STATUS_MAP[p["status"]] !== p["dafter_status"])
    return false;
  if (
    typeof p["collected_amount"] !== "number" ||
    !Number.isFinite(p["collected_amount"]) ||
    p["collected_amount"] < 0
  )
    return false;
  if (typeof p["occurred_at"] !== "string" || !Number.isFinite(Date.parse(p["occurred_at"])))
    return false;
  return true;
}

export const Route = createFileRoute("/api/public/dafter/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["MODRATOR_WEBHOOK_SECRET"]?.trim();
        if (!secret) return new Response("not configured", { status: 503 });
        const raw = await request.text();
        if (raw.length > 1_000_000) return new Response("too large", { status: 413 });
        if (!verifyDafterSignature(raw, request.headers.get("x-modrator-signature"), secret))
          return new Response("invalid signature", { status: 401 });
        let payload: unknown;
        try {
          payload = JSON.parse(raw);
        } catch {
          return new Response("invalid json", { status: 400 });
        }
        if (!validPayload(payload)) return new Response("invalid payload", { status: 400 });

        const hash = createHash("sha256").update(raw, "utf8").digest("hex");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data, error } = await supabaseAdmin.rpc("apply_dafter_order_status", {
          _payload: payload as Json,
          _payload_hash: hash,
        });
        if (error) {
          console.error("Dafter status webhook apply failed", error.code ?? "unknown");
          return new Response("status update unavailable", { status: 500 });
        }
        const duplicate = Boolean(
          data &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          "duplicate" in data &&
          data["duplicate"] === true,
        );
        return Response.json({ ok: true, duplicate }, { status: 200 });
      },
    },
  },
});

import { verifyDafterSignature } from "@/core/integrations/dafter/signature";
import { getConfiguredDafterWebhookSecret } from "@/lib/dafter-config.server";

/** Dafter hands its signing secret only to the holder of a valid installation-bound OAuth token. */
export const DAFTER_WEBHOOK_SECRET_PATH = "/api/public/integrations/modrator/webhook-secret";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET_SHAPE = /^[\x21-\x7e]{32,512}$/;
const PULL_INTERVAL_MS = 60_000;
// Best-effort per-instance throttle so unsigned traffic cannot make us call Dafter in a loop.
const lastPull = new Map<string, number>();

type InstallationReader = {
  from: (table: string) => {
    select: (columns: string) => {
      eq: (column: string, value: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => PromiseLike<{ data: { user_id?: string } | null; error: unknown }>;
        };
      };
    };
  };
};

/**
 * Asks Dafter for the secret it signs webhooks with, authenticated by the installation's own
 * OAuth token. The installation id alone is never trusted: it is only the hint for which token
 * to use. Any failure returns null, so the caller keeps rejecting the request.
 */
export async function pullDafterWebhookSecret(installationId: string): Promise<string | null> {
  if (!UUID.test(installationId)) return null;
  const now = Date.now();
  const last = lastPull.get(installationId);
  if (last !== undefined && now - last < PULL_INTERVAL_MS) return null;
  if (lastPull.size > 500) lastPull.clear();
  lastPull.set(installationId, now);
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as InstallationReader;
    const { data, error } = await db
      .from("dafter_workspace_installations")
      .select("id,user_id")
      .eq("id", installationId)
      .eq("status", "active")
      .maybeSingle();
    if (error || !data?.user_id) return null;
    const { dafterAccessTokenForUser } = await import("@/lib/dafter-client.server");
    const { DAFTER_DEFAULT_ORIGIN } = await import("@/lib/dafter-config.server");
    const token = await dafterAccessTokenForUser(data.user_id);
    const url = new URL(
      DAFTER_WEBHOOK_SECRET_PATH,
      process.env["DAFTER_OUTBOUND_URL"] || DAFTER_DEFAULT_ORIGIN,
    );
    if (url.protocol !== "https:") return null;
    const response = await fetch(url, {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "x-dafter-installation-id": installationId,
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    const text = await response.text();
    if (text.length > 4_096) return null;
    const body: unknown = JSON.parse(text);
    const secret =
      body && typeof body === "object" ? (body as Record<string, unknown>)["secret"] : null;
    return typeof secret === "string" && SECRET_SHAPE.test(secret) ? secret : null;
  } catch {
    return null;
  }
}

export type DafterWebhookVerdict = "verified" | "invalid" | "unavailable";

/**
 * A Dafter webhook is accepted only with a valid HMAC signature. When the stored secret does not
 * match (or is missing), the secret is re-synced from Dafter over OAuth and the same request is
 * checked again, so the two sides agree without anyone copying secrets by hand.
 */
export async function verifyDafterWebhook(
  rawBody: string,
  signature: string,
  installationId: string | null,
): Promise<DafterWebhookVerdict> {
  let stored: string | null = null;
  try {
    stored = await getConfiguredDafterWebhookSecret();
  } catch {
    stored = null;
  }
  if (stored && (await verifyDafterSignature(rawBody, signature, stored))) return "verified";
  if (installationId) {
    const fresh = await pullDafterWebhookSecret(installationId);
    if (fresh && fresh !== stored && (await verifyDafterSignature(rawBody, signature, fresh))) {
      try {
        const { saveDafterWebhookSecret } = await import("@/lib/dafter-config.server");
        await saveDafterWebhookSecret(fresh);
      } catch {
        console.error("Dafter webhook secret could not be stored after re-sync");
      }
      return "verified";
    }
  }
  return stored ? "invalid" : "unavailable";
}

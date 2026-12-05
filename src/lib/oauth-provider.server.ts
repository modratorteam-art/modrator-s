import { decodeBasicAuthorization, verifyClientSecret } from "@/lib/oauth-core";

export async function oauthDb() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

export function oauthJson(body: Record<string, unknown>, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "no-store",
      Pragma: "no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function oauthError(error: string, status: number): Response {
  return oauthJson({ error }, status);
}

export async function readOAuthBody(request: Request): Promise<URLSearchParams | null> {
  const contentType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > 16_384) return null;
  let text: string;
  try {
    text = await request.text();
  } catch {
    return null;
  }
  if (text.length > 16_384) return null;
  if (contentType === "application/x-www-form-urlencoded") return new URLSearchParams(text);
  if (contentType === "application/json") {
    try {
      const value = JSON.parse(text) as unknown;
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const params = new URLSearchParams();
      for (const [key, item] of Object.entries(value)) {
        if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") {
          params.set(key, String(item));
        } else if (item !== null && item !== undefined) {
          return null;
        }
      }
      return params;
    } catch {
      return null;
    }
  }
  return null;
}

export type AuthenticatedOAuthClient = {
  client_id: string;
  name: string;
  client_secret_hash: string;
  is_active: boolean;
};

export async function authenticateOAuthClient(
  request: Request,
  params: URLSearchParams,
): Promise<AuthenticatedOAuthClient | null> {
  const basicHeader = request.headers.get("authorization");
  const basic = decodeBasicAuthorization(basicHeader);
  if (basicHeader && !basic) return null;
  const formId = params.get("client_id") ?? "";
  const formSecret = params.get("client_secret") ?? "";
  if (basic && formSecret) return null;
  const clientId = basic?.clientId ?? formId;
  const clientSecret = basic?.clientSecret ?? formSecret;
  if (!clientId || clientId.length > 200 || !clientSecret || clientSecret.length > 512) return null;
  if (basic && formId && formId !== basic.clientId) return null;
  const db = await oauthDb();
  const { data: client, error } = await db
    .from("oauth_clients")
    .select("client_id,name,client_secret_hash,is_active")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error || !client || !client.is_active) return null;
  if (!(await verifyClientSecret(clientSecret, client.client_secret_hash))) return null;
  return client as AuthenticatedOAuthClient;
}

export function bearerToken(request: Request): string | null {
  const value = request.headers.get("authorization") ?? "";
  const match = /^Bearer ([A-Za-z0-9._~-]{20,512})$/.exec(value);
  return match?.[1] ?? null;
}

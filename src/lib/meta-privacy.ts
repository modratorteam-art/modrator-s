// Shared handler for Meta's Deauthorize + Data Deletion callbacks (signed_request verified with the App Secret).
export async function handlePrivacyCallback(request: Request, kind: "deletion" | "deauthorize"): Promise<Response> {
  const ct = request.headers.get("content-type") ?? "";
  const text = await request.text();
  if (text.length > 16 * 1024) return new Response("too large", { status: 413 });
  let signed: string | null = null;
  if (ct.includes("application/json")) { try { signed = JSON.parse(text)?.signed_request ?? null; } catch { /* bad */ } }
  else signed = new URLSearchParams(text).get("signed_request");
  if (!signed) return new Response("missing signed_request", { status: 400 });
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { metaSecret, handleMetaPrivacyRequest, metaConfig } = await import("@/lib/meta.server");
  const appSecret = await metaSecret(supabaseAdmin, "appSecret");
  if (!appSecret) return new Response("not configured", { status: 503 });
  const { parseSignedRequest } = await import("@/core/channels/meta-privacy");
  const sr = await parseSignedRequest(signed, appSecret);
  if (!sr) return new Response("invalid signature", { status: 401 });
  try {
    const { code } = await handleMetaPrivacyRequest(supabaseAdmin, kind, sr.user_id);
    if (kind === "deauthorize") return new Response("ok", { status: 200 });
    const base = (await metaConfig(supabaseAdmin)).baseUrl ?? new URL(request.url).origin;
    return Response.json({ url: `${base}/api/public/meta/deletion-status?code=${encodeURIComponent(code)}`, confirmation_code: code });
  } catch (e) {
    console.error(`meta ${kind} failed`, e instanceof Error ? e.message : e);
    return new Response("processing failed", { status: 500 });
  }
}

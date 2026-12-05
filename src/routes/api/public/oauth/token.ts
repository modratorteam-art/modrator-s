import { createFileRoute } from "@tanstack/react-router";
import { randomBase64Url, sha256Base64Url, sha256Hex, isPkceVerifier } from "@/lib/oauth-core";
import {
  authenticateOAuthClient,
  oauthError,
  oauthJson,
  readOAuthBody,
  oauthDb,
} from "@/lib/oauth-provider.server";

const ACCESS_TTL_SECONDS = 30 * 60;
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60;
const PREFIX = "modr_";

export const Route = createFileRoute("/api/public/oauth/token")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } }),
      POST: async ({ request }) => {
        const params = await readOAuthBody(request);
        if (!params) return oauthError("invalid_request", 400);
        const client = await authenticateOAuthClient(request, params);
        if (!client) {
          return new Response(JSON.stringify({ error: "invalid_client" }), {
            status: 401,
            headers: {
              "Content-Type": "application/json",
              "Cache-Control": "no-store",
              Pragma: "no-cache",
              "WWW-Authenticate": 'Basic realm="Modrator OAuth"',
            },
          });
        }

        const grantType = params.get("grant_type");
        const db = await oauthDb();
        const accessToken = `${PREFIX}at_${randomBase64Url(36)}`;
        const refreshToken = `${PREFIX}rt_${randomBase64Url(36)}`;
        const accessExpiresAt = new Date(Date.now() + ACCESS_TTL_SECONDS * 1000).toISOString();
        const refreshExpiresAt = new Date(Date.now() + REFRESH_TTL_SECONDS * 1000).toISOString();

        if (grantType === "authorization_code") {
          const code = params.get("code") ?? "";
          const redirectUri = params.get("redirect_uri") ?? "";
          const verifier = params.get("code_verifier") ?? "";
          if (
            code.length < 20 ||
            code.length > 256 ||
            redirectUri.length > 2048 ||
            !isPkceVerifier(verifier)
          ) {
            return oauthError("invalid_grant", 400);
          }
          const codeChallenge = await sha256Base64Url(verifier);
          const { data, error } = await db.rpc("oauth_redeem_authorization_code", {
            p_code_hash: await sha256Hex(code),
            p_client_id: client.client_id,
            p_redirect_uri: redirectUri,
            p_code_challenge: codeChallenge,
            p_access_token_hash: await sha256Hex(accessToken),
            p_refresh_token_hash: await sha256Hex(refreshToken),
            p_access_expires_at: accessExpiresAt,
            p_refresh_expires_at: refreshExpiresAt,
          });
          const grant = Array.isArray(data) ? data[0] : data;
          if (error || !grant?.user_id) return oauthError("invalid_grant", 400);
          return oauthJson({
            access_token: accessToken,
            token_type: "Bearer",
            expires_in: ACCESS_TTL_SECONDS,
            refresh_token: refreshToken,
            scope: Array.isArray(grant.scopes) ? grant.scopes.join(" ") : "user:profile",
          });
        }

        if (grantType === "refresh_token") {
          const oldRefreshToken = params.get("refresh_token") ?? "";
          if (oldRefreshToken.length < 20 || oldRefreshToken.length > 512)
            return oauthError("invalid_grant", 400);
          const { data, error } = await db.rpc("oauth_rotate_refresh_token", {
            p_refresh_token_hash: await sha256Hex(oldRefreshToken),
            p_client_id: client.client_id,
            p_new_access_token_hash: await sha256Hex(accessToken),
            p_new_refresh_token_hash: await sha256Hex(refreshToken),
            p_access_expires_at: accessExpiresAt,
            p_refresh_expires_at: refreshExpiresAt,
          });
          const grant = Array.isArray(data) ? data[0] : data;
          if (error || !grant || grant.result !== "rotated")
            return oauthError("invalid_grant", 400);
          return oauthJson({
            access_token: accessToken,
            token_type: "Bearer",
            expires_in: ACCESS_TTL_SECONDS,
            refresh_token: refreshToken,
            scope: Array.isArray(grant.scopes) ? grant.scopes.join(" ") : "user:profile",
          });
        }

        return oauthError("unsupported_grant_type", 400);
      },
    },
  },
});

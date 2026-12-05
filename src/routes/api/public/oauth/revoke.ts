import { createFileRoute } from "@tanstack/react-router";
import { sha256Hex } from "@/lib/oauth-core";
import {
  authenticateOAuthClient,
  oauthDb,
  oauthError,
  oauthJson,
  readOAuthBody,
} from "@/lib/oauth-provider.server";

export const Route = createFileRoute("/api/public/oauth/revoke")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: { Allow: "POST, OPTIONS" } }),
      POST: async ({ request }) => {
        const params = await readOAuthBody(request);
        if (!params) return oauthError("invalid_request", 400);
        const client = await authenticateOAuthClient(request, params);
        if (!client) return oauthError("invalid_client", 401);
        const rawToken = params.get("token") ?? "";
        if (rawToken.length < 20 || rawToken.length > 512) return oauthJson({});
        const tokenHash = await sha256Hex(rawToken);
        const db = await oauthDb();
        const { data: grant, error } = await db
          .from("oauth_issued_user_tokens")
          .update({ revoked_at: new Date().toISOString() })
          .eq("client_id", client.client_id)
          .is("revoked_at", null)
          .or(`token_hash.eq.${tokenHash},refresh_token_hash.eq.${tokenHash}`)
          .select("token_family_id")
          .maybeSingle();
        if (error) return oauthError("server_error", 500);
        if (!grant) {
          const { data: history } = await db
            .from("oauth_refresh_token_history")
            .select("token_family_id")
            .eq("token_hash", tokenHash)
            .eq("client_id", client.client_id)
            .maybeSingle();
          if (history?.token_family_id) {
            await db
              .from("oauth_issued_user_tokens")
              .update({ revoked_at: new Date().toISOString() })
              .eq("token_family_id", history.token_family_id)
              .is("revoked_at", null);
          }
        }
        return oauthJson({});
      },
    },
  },
});

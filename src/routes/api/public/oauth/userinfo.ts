import { createFileRoute } from "@tanstack/react-router";
import { sha256Hex } from "@/lib/oauth-core";
import { bearerToken, oauthDb, oauthError, oauthJson } from "@/lib/oauth-provider.server";

export const Route = createFileRoute("/api/public/oauth/userinfo")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: { Allow: "GET, OPTIONS" } }),
      GET: async ({ request }) => {
        const token = bearerToken(request);
        if (!token) return oauthError("invalid_token", 401);
        const db = await oauthDb();
        const { data: grant, error } = await db
          .from("oauth_issued_user_tokens")
          .select("client_id,user_id,scopes,expires_at,revoked_at")
          .eq("token_hash", await sha256Hex(token))
          .maybeSingle();
        if (error || !grant || grant.revoked_at || Date.parse(grant.expires_at) <= Date.now()) {
          return oauthError("invalid_token", 401);
        }
        if (!grant.scopes?.includes("user:profile")) return oauthError("insufficient_scope", 403);
        const { data: client, error: clientError } = await db
          .from("oauth_clients")
          .select("is_active")
          .eq("client_id", grant.client_id)
          .maybeSingle();
        if (clientError || !client?.is_active) return oauthError("invalid_token", 401);

        const { data: authData, error: userError } = await db.auth.admin.getUserById(grant.user_id);
        if (userError || !authData.user) return oauthError("invalid_token", 401);
        const user = authData.user;
        const email = typeof user.email === "string" ? user.email : null;
        const metadata =
          user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {};
        const metadataName =
          (metadata as Record<string, unknown>)["full_name"] ??
          (metadata as Record<string, unknown>)["name"];
        const name =
          typeof metadataName === "string" && metadataName.trim()
            ? metadataName.trim().slice(0, 256)
            : (email?.split("@")[0] ?? "مستخدم Modrator");
        return oauthJson({ sub: user.id, id: user.id, name, email });
      },
    },
  },
});

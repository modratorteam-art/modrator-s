import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  appendOAuthParams,
  isPkceChallenge,
  isSafeOAuthRedirectUri,
  parseScopes,
  randomBase64Url,
  sha256Hex,
} from "@/lib/oauth-core";
import { oauthDb } from "@/lib/oauth-provider.server";

const authorizationInput = z.object({
  clientId: z.string().min(8).max(200),
  redirectUri: z.string().min(1).max(2048).refine(isSafeOAuthRedirectUri),
  state: z.string().min(16).max(512),
  responseType: z.literal("code"),
  scope: z.string().min(1).max(500),
  codeChallenge: z.string().refine(isPkceChallenge),
  codeChallengeMethod: z.literal("S256"),
});

type AuthorizationInput = z.infer<typeof authorizationInput>;

async function validateAuthorizationRequest(input: AuthorizationInput) {
  const scopes = parseScopes(input.scope);
  if (!scopes) throw new Error("النطاق المطلوب غير مدعوم");
  const db = await oauthDb();
  const { data: client, error } = await db
    .from("oauth_clients")
    .select("client_id,name,redirect_uris,allowed_scopes,is_active")
    .eq("client_id", input.clientId)
    .maybeSingle();
  if (error || !client || !client.is_active) throw new Error("التطبيق غير موجود أو موقوف");
  if (!client.redirect_uris.includes(input.redirectUri))
    throw new Error("عنوان العودة غير مسجل لهذا التطبيق");
  if (!scopes.every((scope) => client.allowed_scopes.includes(scope))) {
    throw new Error("التطبيق غير مسجل للنطاق المطلوب");
  }
  return { db, client, scopes };
}

export const getOAuthAuthorizationRequest = createServerFn({ method: "GET" })
  .inputValidator(authorizationInput)
  .handler(async ({ data }) => {
    const { client, scopes } = await validateAuthorizationRequest(data);
    return {
      clientName: client.name as string,
      scopes: scopes.map((scope) => ({
        id: scope,
        label:
          scope === "user:profile"
            ? "قراءة بيانات ملفك الشخصي الأساسية (الاسم والبريد الإلكتروني)"
            : scope,
      })),
    };
  });

export const denyOAuthAuthorization = createServerFn({ method: "POST" })
  .inputValidator(authorizationInput)
  .handler(async ({ data }) => {
    await validateAuthorizationRequest(data);
    return {
      redirectTo: appendOAuthParams(data.redirectUri, {
        error: "access_denied",
        state: data.state,
      }),
    };
  });

export const approveOAuthAuthorization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(authorizationInput)
  .handler(async ({ context, data }) => {
    const { db, client, scopes } = await validateAuthorizationRequest(data);
    const code = randomBase64Url(36);
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const { error } = await db.from("oauth_authorization_codes").insert({
      code_hash: await sha256Hex(code),
      client_id: client.client_id,
      user_id: context.userId,
      redirect_uri: data.redirectUri,
      scopes,
      code_challenge: data.codeChallenge,
      expires_at: expiresAt,
    });
    if (error) throw new Error("تعذر إصدار كود التفويض");
    await db.from("oauth_authorization_codes").delete().lt("expires_at", new Date().toISOString());
    return {
      redirectTo: appendOAuthParams(data.redirectUri, {
        code,
        state: data.state,
      }),
    };
  });

export const exchangeOAuthAuthorizationCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ code: z.string().min(20).max(256), state: z.string().min(20).max(256) }),
  )
  .handler(async ({ context, data }) => {
    const db = await oauthDb();
    const stateHash = await sha256Hex(data.state);
    const now = new Date().toISOString();
    const { data: state, error: stateError } = await db
      .from("oauth_client_states")
      .update({ consumed_at: now })
      .eq("state_hash", stateHash)
      .eq("user_id", context.userId)
      .is("consumed_at", null)
      .gt("expires_at", now)
      .select("code_verifier_ciphertext,code_verifier_iv,requested_scopes")
      .maybeSingle();
    if (stateError || !state)
      throw new Error("انتهت جلسة الربط أو استُخدمت؛ أعد المحاولة من صفحة التكاملات");

    const { vaultOpen } = await import("@/lib/vault.server");
    const verifierBox = await vaultOpen(
      { ciphertext: state.code_verifier_ciphertext, iv: state.code_verifier_iv },
      [],
    );
    const config = await (await import("@/lib/dafter-config.server")).getDafterConfig();
    if (!config) throw new Error("إعداد تكامل Dafter غير متاح");
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: data.code,
      redirect_uri: config.redirectUri,
      code_verifier: verifierBox.plain,
    });
    const fetchProviderJson = (await import("@/lib/dafter-config.server")).fetchProviderJson;
    const tokens = await fetchProviderJson(
      config.tokenUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form,
      },
      "Dafter token endpoint",
    );
    const accessToken = typeof tokens["access_token"] === "string" ? tokens["access_token"] : "";
    const refreshToken = typeof tokens["refresh_token"] === "string" ? tokens["refresh_token"] : "";
    if (
      accessToken.length < 20 ||
      accessToken.length > 8192 ||
      (refreshToken && refreshToken.length > 8192)
    ) {
      throw new Error("أعاد Dafter رموزاً غير صالحة");
    }
    const tokenType =
      typeof tokens["token_type"] === "string" && tokens["token_type"].length <= 32
        ? tokens["token_type"]
        : "Bearer";
    if (tokenType.toLowerCase() !== "bearer")
      throw new Error("نوع الرمز المعاد من Dafter غير مدعوم");
    const expiresIn =
      typeof tokens["expires_in"] === "number"
        ? tokens["expires_in"]
        : Number(tokens["expires_in"] ?? 0);
    const expiresAt =
      Number.isFinite(expiresIn) && expiresIn > 0
        ? new Date(Date.now() + Math.min(expiresIn, 2_592_000) * 1000).toISOString()
        : null;

    const userinfo = await fetchProviderJson(
      config.userinfoUrl,
      {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      },
      "Dafter userinfo",
    );
    const remoteIdValue = userinfo["sub"] ?? userinfo["id"] ?? userinfo["user_id"];
    const remoteAccountId =
      typeof remoteIdValue === "string" || typeof remoteIdValue === "number"
        ? String(remoteIdValue).slice(0, 256)
        : "";
    if (!remoteAccountId) throw new Error("استجابة Dafter لا تحتوي معرّف الحساب الثابت sub/id");
    const labelValue =
      userinfo["name"] ?? userinfo["full_name"] ?? userinfo["email"] ?? userinfo["username"];
    const remoteAccountLabel =
      typeof labelValue === "string" ? labelValue.slice(0, 256) : remoteAccountId;

    const { vaultSeal } = await import("@/lib/vault.server");
    const encryptedAccess = await vaultSeal(accessToken);
    const encryptedRefresh = refreshToken ? await vaultSeal(refreshToken) : null;
    const grantedScopes = Array.isArray(tokens["scope"])
      ? tokens["scope"].filter((scope): scope is string => typeof scope === "string")
      : typeof tokens["scope"] === "string"
        ? tokens["scope"].split(/\s+/).filter(Boolean)
        : ((state.requested_scopes as string[] | null) ?? ["user:profile"]);
    const { error: saveError } = await db.from("oauth_connections").upsert(
      {
        user_id: context.userId,
        provider: "dafter",
        access_token_ciphertext: encryptedAccess.ciphertext,
        access_token_iv: encryptedAccess.iv,
        refresh_token_ciphertext: encryptedRefresh?.ciphertext ?? null,
        refresh_token_iv: encryptedRefresh?.iv ?? null,
        token_type: "Bearer",
        scopes: grantedScopes,
        expires_at: expiresAt,
        remote_account_id: remoteAccountId,
        remote_account_label: remoteAccountLabel,
        status: "connected",
      },
      { onConflict: "user_id,provider" },
    );
    if (saveError) throw new Error("تعذر حفظ اتصال Dafter المشفر");
    // The user only presses "connect": activation and catalog sync happen here automatically.
    const { hasDafterOrderWriteScope } = await import("@/core/integrations/dafter/scopes");
    if (hasDafterOrderWriteScope(grantedScopes)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: activated } = await (db as any)
        .from("dafter_workspace_installations")
        .update({ status: "active", updated_at: new Date().toISOString() })
        .eq("user_id", context.userId)
        .eq("status", "pending")
        .select("workspace_id");
      for (const row of (activated ?? []) as { workspace_id: string }[]) {
        try {
          const { syncDafterDeliveryCatalogForWorkspace } =
            await import("@/lib/dafter-delivery-catalog-sync.server");
          await syncDafterDeliveryCatalogForWorkspace(row.workspace_id, context.userId);
        } catch (error) {
          console.error("Dafter auto catalog sync failed", error instanceof Error ? error.message : "unknown");
        }
      }
    }
    return { remoteAccountLabel, expiresAt };
  });

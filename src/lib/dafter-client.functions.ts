import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { randomBase64Url, sha256Base64Url, sha256Hex } from "@/lib/oauth-core";
import { oauthDb } from "@/lib/oauth-provider.server";

export const getDafterConnection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let configured = false;
    try {
      const dafterConfig = await import("@/lib/dafter-config.server");
      configured = !!(await dafterConfig.getDafterConfig());
    } catch {
      configured = false;
    }
    const db = await oauthDb();
    const { data, error } = await db
      .from("oauth_connections")
      .select("status,scopes,expires_at,remote_account_label,created_at,updated_at")
      .eq("user_id", context.userId)
      .eq("provider", "dafter")
      .maybeSingle();
    if (error) throw new Error("تعذر تحميل حالة اتصال Dafter");
    return {
      configured,
      connection: data?.status === "revoked" ? null : (data ?? null),
    };
  });

export const startDafterConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const config = await (await import("@/lib/dafter-config.server")).getDafterConfig();
    if (!config) throw new Error("تكامل Dafter غير مهيأ بعد؛ يجب إعداد بيانات OAuth الخادمية");
    const state = randomBase64Url(32);
    const verifier = randomBase64Url(32);
    const challenge = await sha256Base64Url(verifier);
    const { vaultSeal } = await import("@/lib/vault.server");
    const verifierBox = await vaultSeal(verifier);
    const db = await oauthDb();
    const now = Date.now();
    const { error } = await db.from("oauth_client_states").insert({
      state_hash: await sha256Hex(state),
      user_id: context.userId,
      code_verifier_ciphertext: verifierBox.ciphertext,
      code_verifier_iv: verifierBox.iv,
      expires_at: new Date(now + 15 * 60_000).toISOString(),
    });
    if (error) throw new Error("تعذر بدء جلسة الربط؛ أعد المحاولة");
    await db.from("oauth_client_states").delete().lt("expires_at", new Date(now).toISOString());
    const authorize = new URL(config.authorizeUrl);
    authorize.searchParams.set("client_id", config.clientId);
    authorize.searchParams.set("redirect_uri", config.redirectUri);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("scope", "user:profile");
    authorize.searchParams.set("code_challenge", challenge);
    authorize.searchParams.set("code_challenge_method", "S256");
    return { authorizeUrl: authorize.toString() };
  });

export const disconnectDafter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await (await import("@/lib/dafter-client.server")).disconnectDafterForUser(context.userId);
    return { ok: true };
  });

export const listGrantedOAuthApps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await oauthDb();
    const { data: grants, error } = await db
      .from("oauth_issued_user_tokens")
      .select("id,client_id,scopes,expires_at,refresh_expires_at,revoked_at,created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("تعذر تحميل التطبيقات المصرح لها");
    const clientIds = [...new Set((grants ?? []).map((grant) => grant.client_id))];
    const names = new Map<string, string>();
    if (clientIds.length) {
      const { data: clients } = await db
        .from("oauth_clients")
        .select("client_id,name")
        .in("client_id", clientIds);
      for (const client of clients ?? []) names.set(client.client_id, client.name);
    }
    return (grants ?? []).map((grant) => ({
      ...grant,
      client_name: names.get(grant.client_id) ?? "تطبيق غير معروف",
      active: !grant.revoked_at && Date.parse(grant.expires_at) > Date.now(),
    }));
  });

export const revokeGrantedOAuthApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ grantId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const db = await oauthDb();
    const { data: row, error } = await db
      .from("oauth_issued_user_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.grantId)
      .eq("user_id", context.userId)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error || !row) throw new Error("التفويض غير موجود أو سبق إلغاؤه");
    return { ok: true };
  });

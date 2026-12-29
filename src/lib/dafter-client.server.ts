import { oauthDb } from "@/lib/oauth-provider.server";
import {
  DafterProviderError,
  fetchProviderJson,
  getDafterConfig,
} from "@/lib/dafter-config.server";

async function openBox(ciphertext: string, iv: string): Promise<string> {
  const { vaultOpen } = await import("@/lib/vault.server");
  return (await vaultOpen({ ciphertext, iv }, [])).plain;
}

async function sealBox(plain: string): Promise<{ ciphertext: string; iv: string }> {
  const { vaultSeal } = await import("@/lib/vault.server");
  return vaultSeal(plain);
}

async function fetchCurrent(userId: string) {
  const db = await oauthDb();
  const { data, error } = await db
    .from("oauth_connections")
    .select(
      "id,user_id,provider,access_token_ciphertext,access_token_iv,refresh_token_ciphertext,refresh_token_iv,token_type,scopes,expires_at,remote_account_id,remote_account_label,status,created_at,updated_at",
    )
    .eq("user_id", userId)
    .eq("provider", "dafter")
    .maybeSingle();
  if (error) throw new Error("تعذر قراءة اتصال Dafter");
  return data;
}

type DafterConnection = NonNullable<Awaited<ReturnType<typeof fetchCurrent>>>;

async function accessTokenOf(row: DafterConnection): Promise<string> {
  if (!row?.access_token_ciphertext || !row.access_token_iv)
    throw new Error("لا يوجد رمز Dafter صالح");
  return openBox(row.access_token_ciphertext, row.access_token_iv);
}

async function freshestAccessToken(userId: string, priorUpdatedAt: string): Promise<string | null> {
  const current = await fetchCurrent(userId);
  if (current?.status === "connected" && current.updated_at !== priorUpdatedAt) {
    return accessTokenOf(current);
  }
  return null;
}

export async function dafterAccessTokenForUser(userId: string): Promise<string> {
  let row = await fetchCurrent(userId);
  if (!row || row.status !== "connected") throw new Error("لا يوجد اتصال نشط بحساب Dafter");
  const expires = row.expires_at ? Date.parse(row.expires_at) : Number.POSITIVE_INFINITY;
  if (expires > Date.now() + 90_000) return accessTokenOf(row);
  if (!row.refresh_token_ciphertext || !row.refresh_token_iv) {
    const db = await oauthDb();
    await db
      .from("oauth_connections")
      .update({ status: "expired" })
      .eq("id", row.id)
      .eq("user_id", userId);
    throw new Error("انتهت صلاحية اتصال Dafter؛ أعد ربط الحساب");
  }
  const config = await getDafterConfig();
  if (!config) throw new Error("إعداد تكامل Dafter غير متاح");
  const oldUpdatedAt = row.updated_at as string;
  const oldRefreshToken = await openBox(row.refresh_token_ciphertext, row.refresh_token_iv);
  let tokens: Record<string, unknown>;
  try {
    tokens = await fetchProviderJson(
      config.tokenUrl,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: oldRefreshToken,
          client_id: config.clientId,
          client_secret: config.clientSecret,
        }),
      },
      "Dafter refresh endpoint",
    );
  } catch (error) {
    const fresh = await freshestAccessToken(userId, oldUpdatedAt);
    if (fresh) return fresh;
    const permanent =
      error instanceof DafterProviderError &&
      !error.temporary &&
      ["invalid_grant", "invalid_client", "unauthorized_client"].includes(error.errorCode ?? "");
    if (permanent) {
      const db = await oauthDb();
      await db
        .from("oauth_connections")
        .update({ status: "expired" })
        .eq("id", row.id)
        .eq("user_id", userId)
        .eq("updated_at", oldUpdatedAt);
      throw new Error("انتهت صلاحية اتصال Dafter؛ أعد ربط الحساب");
    }
    throw new Error("تعذر تجديد اتصال Dafter مؤقتاً؛ ستُعاد المحاولة");
  }

  const accessToken = typeof tokens["access_token"] === "string" ? tokens["access_token"] : "";
  const refreshedRefresh =
    typeof tokens["refresh_token"] === "string" && tokens["refresh_token"].length > 0
      ? tokens["refresh_token"]
      : oldRefreshToken;
  if (accessToken.length < 20 || accessToken.length > 8192 || refreshedRefresh.length > 8192) {
    throw new Error("أعاد Dafter رموزاً غير صالحة أثناء التجديد");
  }
  const expiresIn =
    typeof tokens["expires_in"] === "number"
      ? tokens["expires_in"]
      : Number(tokens["expires_in"] ?? 0);
  const expiresAt =
    Number.isFinite(expiresIn) && expiresIn > 0
      ? new Date(Date.now() + Math.min(expiresIn, 2_592_000) * 1000).toISOString()
      : null;
  const accessBox = await sealBox(accessToken);
  const refreshBox = await sealBox(refreshedRefresh);
  const db = await oauthDb();
  const { data: updated, error } = await db
    .from("oauth_connections")
    .update({
      access_token_ciphertext: accessBox.ciphertext,
      access_token_iv: accessBox.iv,
      refresh_token_ciphertext: refreshBox.ciphertext,
      refresh_token_iv: refreshBox.iv,
      expires_at: expiresAt,
      status: "connected",
    })
    .eq("id", row.id)
    .eq("user_id", userId)
    .eq("updated_at", oldUpdatedAt)
    .select("id")
    .maybeSingle();
  if (error) throw new Error("تعذر حفظ رموز Dafter الجديدة");
  if (updated) return accessToken;
  const fresh = await freshestAccessToken(userId, oldUpdatedAt);
  if (fresh) return fresh;
  row = await fetchCurrent(userId);
  if (row?.status === "connected") return accessTokenOf(row);
  throw new Error("تغير اتصال Dafter أثناء التجديد؛ أعد ربط الحساب");
}

export async function disconnectDafterForUser(userId: string): Promise<void> {
  const db = await oauthDb();
  const row = await fetchCurrent(userId);
  if (!row) return;
  const config = await getDafterConfig().catch(() => null);
  if (config?.revokeUrl && row.status === "connected") {
    try {
      const token =
        row.refresh_token_ciphertext && row.refresh_token_iv
          ? await openBox(row.refresh_token_ciphertext, row.refresh_token_iv)
          : await accessTokenOf(row);
      await fetch(config.revokeUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          token,
          client_id: config.clientId,
          client_secret: config.clientSecret,
        }),
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      // Local disconnect remains authoritative even if the optional Dafter revoke endpoint is unavailable.
    }
  }
  const { error } = await db
    .from("oauth_connections")
    .update({
      status: "revoked",
      access_token_ciphertext: "",
      access_token_iv: "",
      refresh_token_ciphertext: null,
      refresh_token_iv: null,
    })
    .eq("id", row.id)
    .eq("user_id", userId);
  if (error) throw new Error("تعذر فصل اتصال Dafter");

  // Revoking the user-level OAuth connection disables every workspace binding owned by it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = (await import("@/integrations/supabase/client.server")).supabaseAdmin as any;
  const { error: bindingError } = await admin
    .from("dafter_workspace_installations")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .neq("status", "revoked");
  if (bindingError) throw new Error("تم فصل Dafter لكن تعذر إبطال ربط المساحات");
}

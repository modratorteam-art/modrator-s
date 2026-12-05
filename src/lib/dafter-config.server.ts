export type DafterConfig = {
  clientId: string;
  clientSecret: string;
  authorizeUrl: URL;
  tokenUrl: URL;
  userinfoUrl: URL;
  revokeUrl: URL | null;
  redirectUri: string;
};

type DafterVaultSettings = {
  client_id: string;
  client_secret: string;
  authorize_url: string;
  token_url: string;
  userinfo_url: string;
  revoke_url: string;
  public_base_url: string;
};

const EMPTY_SETTINGS: DafterVaultSettings = {
  client_id: "",
  client_secret: "",
  authorize_url: "",
  token_url: "",
  userinfo_url: "",
  revoke_url: "",
  public_base_url: "",
};
const VAULT_CACHE_MS = 30_000;
let vaultSettingsCache: { expiresAt: number; promise: Promise<DafterVaultSettings> } | null = null;

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

async function loadVaultSettings(): Promise<DafterVaultSettings> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as {
      rpc: (
        functionName: string,
      ) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
    };
    const { data, error } = await admin.rpc("get_dafter_oauth_config");
    if (error) {
      console.error("Dafter Vault config read failed", error.code ?? "unknown");
      return EMPTY_SETTINGS;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row !== "object") return EMPTY_SETTINGS;
    const record = row as Record<string, unknown>;
    const value = (key: keyof DafterVaultSettings) =>
      typeof record[key] === "string" ? (record[key] as string).trim() : "";
    return {
      client_id: value("client_id"),
      client_secret: value("client_secret"),
      authorize_url: value("authorize_url"),
      token_url: value("token_url"),
      userinfo_url: value("userinfo_url"),
      revoke_url: value("revoke_url"),
      public_base_url: value("public_base_url"),
    };
  } catch {
    console.error("Dafter Vault config read failed");
    return EMPTY_SETTINGS;
  }
}

function getVaultSettings(): Promise<DafterVaultSettings> {
  if (!vaultSettingsCache || vaultSettingsCache.expiresAt <= Date.now()) {
    vaultSettingsCache = {
      expiresAt: Date.now() + VAULT_CACHE_MS,
      promise: loadVaultSettings(),
    };
  }
  return vaultSettingsCache.promise;
}

function providerUrl(value: string, field: string, optional = false): URL | null {
  if (!value && optional) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`إعداد ${field} غير صالح`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error(`يجب أن يستخدم ${field} HTTPS`);
  }
  if (url.username || url.password || url.hash) throw new Error(`إعداد ${field} غير صالح`);
  return url;
}

export async function getDafterConfig(): Promise<DafterConfig | null> {
  const envSettings = {
    client_id: env("DAFTER_CLIENT_ID"),
    client_secret: env("DAFTER_CLIENT_SECRET"),
    authorize_url: env("DAFTER_AUTHORIZE_URL"),
    token_url: env("DAFTER_TOKEN_URL"),
    userinfo_url: env("DAFTER_USERINFO_URL"),
    revoke_url: env("DAFTER_REVOKE_URL"),
    public_base_url: env("MODRATOR_PUBLIC_BASE_URL"),
  };
  const hasCompleteEnv = !!(
    envSettings.client_id &&
    envSettings.client_secret &&
    envSettings.authorize_url &&
    envSettings.token_url &&
    envSettings.userinfo_url &&
    envSettings.public_base_url
  );
  const vaultSettings = hasCompleteEnv ? EMPTY_SETTINGS : await getVaultSettings();
  const setting = (key: keyof DafterVaultSettings) => envSettings[key] || vaultSettings[key];
  const clientId = setting("client_id");
  const clientSecret = setting("client_secret");
  const authorize = setting("authorize_url");
  const token = setting("token_url");
  const userinfo = setting("userinfo_url");
  const baseValue = setting("public_base_url");
  if (!clientId && !clientSecret && !authorize && !token && !userinfo && !baseValue) return null;
  if (!clientId || !clientSecret || !authorize || !token || !userinfo || !baseValue) {
    throw new Error("إعداد تكامل Dafter غير مكتمل؛ يلزم ضبط قيم OAuth الخادمية");
  }
  if (clientId.length > 200 || clientSecret.length < 16 || clientSecret.length > 2048) {
    throw new Error("بيانات اعتماد Dafter غير صالحة");
  }
  const base = providerUrl(baseValue, "MODRATOR_PUBLIC_BASE_URL")!;
  if (base.pathname !== "/" || base.search || base.hash)
    throw new Error("يجب أن يكون MODRATOR_PUBLIC_BASE_URL عنوان أصل فقط");
  return {
    clientId,
    clientSecret,
    authorizeUrl: providerUrl(authorize, "DAFTER_AUTHORIZE_URL")!,
    tokenUrl: providerUrl(token, "DAFTER_TOKEN_URL")!,
    userinfoUrl: providerUrl(userinfo, "DAFTER_USERINFO_URL")!,
    revokeUrl: providerUrl(setting("revoke_url"), "DAFTER_REVOKE_URL", true),
    redirectUri: new URL("/oauth/callback/dafter", base.origin).toString(),
  };
}

export async function fetchProviderJson(
  url: URL,
  init: RequestInit,
  label: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new Error(`تعذر الاتصال بخدمة ${label}`);
  }
  const text = await response.text();
  if (text.length > 32_768) throw new Error(`استجابة ${label} أكبر من الحد المسموح`);
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`استجابة ${label} ليست JSON صالحاً`);
  }
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error(`فشل طلب ${label} (${response.status})`);
  }
  return body as Record<string, unknown>;
}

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

export const DAFTER_DEFAULT_ORIGIN = "https://makhzan-shahn-asaasy.vercel.app";

export function getDafterDeliveryCatalogUrl(): URL {
  const configured = env("DAFTER_DELIVERY_CATALOG_URL");
  const outbound = env("DAFTER_OUTBOUND_URL");
  let url: URL;
  try {
    url = configured
      ? new URL(configured)
      : new URL(
          "/api/public/integrations/modrator/delivery-catalog",
          outbound || DAFTER_DEFAULT_ORIGIN,
        );
  } catch {
    throw new Error("عنوان كتالوج Dafter غير صالح");
  }
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/api/public/integrations/modrator/delivery-catalog" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "يجب أن يكون DAFTER_DELIVERY_CATALOG_URL عنوان HTTPS لمسار كتالوج Dafter المحدد دون بيانات اعتماد أو معاملات",
    );
  }
  return url;
}

const DAFTER_SECRET_COLUMNS = "dafter_webhook_secret_ciphertext,dafter_webhook_secret_iv";
type DafterSecretBoxRow = {
  dafter_webhook_secret_ciphertext: string | null;
  dafter_webhook_secret_iv: string | null;
};
type DbResult<T> = PromiseLike<{ data: T; error: { message: string } | null }>;
type DafterVaultAdmin = {
  from: (table: "platform_vault") => {
    select: (columns: string) => {
      eq: (column: "id", value: 1) => { maybeSingle: () => DbResult<DafterSecretBoxRow | null> };
    };
    update: (values: Partial<DafterSecretBoxRow>) => {
      eq: (
        column: "id",
        value: 1,
      ) => {
        is: (
          column: "dafter_webhook_secret_ciphertext",
          value: null,
        ) => {
          select: (columns: string) => { maybeSingle: () => DbResult<DafterSecretBoxRow | null> };
        };
        select: (columns: "id") => { maybeSingle: () => DbResult<{ id: number } | null> };
      };
    };
  };
};

function assertDafterSecret(secret: string): string {
  // Locally generated secrets are 64 hex characters; a secret re-synced from Dafter may use
  // another printable format, so only length and character set are enforced.
  if (!/^[\x21-\x7e]{32,512}$/.test(secret)) {
    throw new Error("سر Dafter غير صالح");
  }
  return secret;
}

function generateDafterSecret(): string {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function readDafterSecretBox(): Promise<{ ciphertext: string; iv: string } | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as DafterVaultAdmin;
  const { data, error } = await db
    .from("platform_vault")
    .select(DAFTER_SECRET_COLUMNS)
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error("تعذر قراءة إعداد السر المشترك لـ Dafter");
  if (!data) return null;
  const row = data;
  if (!row.dafter_webhook_secret_ciphertext && !row.dafter_webhook_secret_iv) return null;
  if (!row.dafter_webhook_secret_ciphertext || !row.dafter_webhook_secret_iv) {
    throw new Error("تخزين السر المشترك لـ Dafter غير مكتمل");
  }
  return { ciphertext: row.dafter_webhook_secret_ciphertext, iv: row.dafter_webhook_secret_iv };
}

async function openDafterSecretBox(box: { ciphertext: string; iv: string }): Promise<string> {
  const { vaultOpen } = await import("@/lib/vault.server");
  return assertDafterSecret((await vaultOpen(box, [])).plain);
}

async function persistDafterSecretIfMissing(secret: string): Promise<string> {
  const { masterKey, vaultOpen, vaultSeal } = await import("@/lib/vault.server");
  await masterKey();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as DafterVaultAdmin;
  const box = await vaultSeal(secret);
  const { data, error } = await db
    .from("platform_vault")
    .update({ dafter_webhook_secret_ciphertext: box.ciphertext, dafter_webhook_secret_iv: box.iv })
    .eq("id", 1)
    .is("dafter_webhook_secret_ciphertext", null)
    .select(DAFTER_SECRET_COLUMNS)
    .maybeSingle();
  if (error) throw new Error("تعذر حفظ السر المشترك لـ Dafter");
  if (data) return secret;

  // Another request may have won the first-write race. Keep that stored value authoritative.
  const current = await readDafterSecretBox();
  if (!current) throw new Error("تعذر تثبيت السر المشترك لـ Dafter");
  return assertDafterSecret((await vaultOpen(current, [])).plain);
}

/** Reads the persisted secret first; only the first explicit use may install the env or generated fallback. */
export async function getOrGenerateDafterWebhookSecret(): Promise<string> {
  const current = await readDafterSecretBox();
  if (current) return openDafterSecretBox(current);
  const configured = env("DAFTER_WEBHOOK_SECRET");
  return persistDafterSecretIfMissing(assertDafterSecret(configured || generateDafterSecret()));
}

/** Reads an existing secret without generating or persisting a replacement. */
export async function getConfiguredDafterWebhookSecret(): Promise<string> {
  const current = await readDafterSecretBox();
  if (current) return openDafterSecretBox(current);
  const configured = env("DAFTER_WEBHOOK_SECRET");
  if (!configured) throw new Error("Dafter shared webhook secret is not configured");
  return assertDafterSecret(configured);
}

/** Saves a validated shared secret as an encrypted box; never persists plaintext. */
export async function saveDafterWebhookSecret(secret: string): Promise<void> {
  const validated = assertDafterSecret(secret);
  const { masterKey, vaultSeal } = await import("@/lib/vault.server");
  await masterKey();
  const box = await vaultSeal(validated);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as DafterVaultAdmin;
  const { data, error } = await db
    .from("platform_vault")
    .update({ dafter_webhook_secret_ciphertext: box.ciphertext, dafter_webhook_secret_iv: box.iv })
    .eq("id", 1)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("تعذر حفظ السر المشترك لـ Dafter");
}

/** Presence only: neither secrets nor fingerprints cross the server boundary. */
export async function getDafterWebhookSecretStatus(): Promise<{ configured: boolean }> {
  const box = await readDafterSecretBox();
  if (box) {
    await openDafterSecretBox(box);
    return { configured: true };
  }
  const configured = env("DAFTER_WEBHOOK_SECRET");
  if (configured) assertDafterSecret(configured);
  return { configured: !!configured };
}

export class DafterProviderError extends Error {
  readonly status: number | null;
  readonly errorCode: string | null;
  readonly temporary: boolean;
  constructor(
    message: string,
    options: { status?: number | null; errorCode?: string | null; temporary?: boolean } = {},
  ) {
    super(message);
    this.name = "DafterProviderError";
    this.status = options.status ?? null;
    this.errorCode = options.errorCode ?? null;
    this.temporary = options.temporary ?? false;
  }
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
    throw new DafterProviderError(`تعذر الاتصال بخدمة ${label}`, { temporary: true });
  }
  const text = await response.text();
  if (text.length > 32_768)
    throw new DafterProviderError(`استجابة ${label} أكبر من الحد المسموح`, {
      status: response.status,
      temporary: true,
    });
  let body: unknown = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new DafterProviderError(`استجابة ${label} ليست JSON صالحاً`, {
      status: response.status,
      temporary: true,
    });
  }
  const errorCode =
    body &&
    typeof body === "object" &&
    !Array.isArray(body) &&
    typeof (body as Record<string, unknown>)["error"] === "string"
      ? (body as Record<string, string>)["error"]
      : null;
  const permanent =
    (response.status === 400 || response.status === 401) &&
    ["invalid_grant", "invalid_client", "unauthorized_client"].includes(errorCode ?? "");
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)) {
    throw new DafterProviderError(`فشل طلب ${label} (${response.status})`, {
      status: response.status,
      errorCode: errorCode ?? null,
      temporary: !permanent,
    });
  }
  return body as Record<string, unknown>;
}

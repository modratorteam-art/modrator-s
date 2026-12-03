import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { decryptOAuthSecret, encryptOAuthSecret, randomBase64Url } from "./crypto";
import { getApprovedAppPublicInfo, isApprovedAppId } from "./apps";
import { getOAuthEncryptionKey } from "./registry.server";
import { ensureUserWorkspace, getAdminDb, type AdminDb } from "./workspace.server";

export type OAuthTokenAuthMethod = "client_secret_basic" | "client_secret_post" | "none";

export type OAuthProviderInput = {
  appId?: string | undefined;
  name: string;
  outboundEnabled?: boolean | undefined;
  inboundEnabled?: boolean | undefined;
  issuerUrl?: string | undefined;
  metadataUrl?: string | undefined;
  authorizationUrl?: string | undefined;
  tokenUrl?: string | undefined;
  revocationUrl?: string | undefined;
  clientId: string;
  clientSecret?: string | undefined;
  clearClientSecret?: boolean | undefined;
  scopes: string[];
  tokenEndpointAuthMethod: OAuthTokenAuthMethod;
};

export type OAuthProviderConfig = {
  appId: string;
  name: string;
  description: string;
  baseUrl: string | null;
  metadataUrl: string | null;
  clientAuthorizeUrl: string | null;
  clientTokenUrl: string | null;
  clientRevokeUrl: string | null;
  outboundClientId: string;
  outboundClientSecret: string | null;
  defaultOutboundScopes: string[];
  tokenEndpointAuthMethod: OAuthTokenAuthMethod;
  pkceMethod: "S256";
  grantTypes: ["authorization_code", "refresh_token"];
  responseTypes: ["code"];
  hasConfiguredSecret: boolean;
  outboundEnabled: boolean;
  inboundEnabled: boolean;
};

const SELECT_PROVIDER =
  "id, app_id, workspace_id, owner_user_id, status, connected_at, last_refreshed_at, provider_name, issuer_url, metadata_url, authorization_url, token_url, revocation_url, client_id, token_endpoint_auth_method, pkce_method, grant_types, response_types, scopes";

type SavedProviderRow = {
  id: string;
  status: string;
  provider_name: string | null;
  issuer_url: string | null;
  metadata_url: string | null;
  authorization_url: string | null;
  token_url: string | null;
  revocation_url: string | null;
  client_id: string | null;
  token_endpoint_auth_method: string | null;
  scopes: string[] | null;
};

export function isCustomOAuthProviderId(value: string): boolean {
  return /^custom_[0-9a-f-]{36}$/i.test(value);
}

function validateProviderUrl(
  raw: string | undefined,
  label: string,
  optional = false,
): string | null {
  const value = raw?.trim() ?? "";
  if (!value && optional) return null;
  if (!value || value.length > 2048) throw new Error(`${label} مطلوب ويجب ألا يتجاوز 2048 حرفًا.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} ليس رابطًا صالحًا.`);
  }
  const localAllowed =
    process.env["NODE_ENV"] !== "production" &&
    url.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(url.hostname.toLowerCase());
  if (url.protocol !== "https:" && !localAllowed) {
    throw new Error(`${label} يجب أن يستخدم HTTPS.`);
  }
  const host = url.hostname.toLowerCase();
  if (
    url.username ||
    url.password ||
    url.hash ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".test") ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.startsWith("[")
  ) {
    if (!localAllowed)
      throw new Error(`${label} يجب أن يكون عنوان HTTPS عامًا دون بيانات دخول أو hash.`);
  }
  return value;
}

function normalizeScopes(scopes: string[]): string[] {
  const normalized = [...new Set(scopes.map((scope) => scope.trim()).filter(Boolean))];
  if (
    normalized.length > 50 ||
    normalized.some((scope) => scope.length > 120 || /\s/.test(scope))
  ) {
    throw new Error("تحقق من النطاقات؛ الحد الأقصى 50 نطاقًا، ولا يحتوي النطاق الواحد على مسافات.");
  }
  return normalized;
}

export function validateOAuthProviderInput(input: OAuthProviderInput): OAuthProviderInput {
  const name = input.name.trim();
  const clientId = input.clientId.trim();
  if (!name || name.length > 120) throw new Error("اسم الاتصال مطلوب (120 حرفًا كحد أقصى).");
  if (!clientId || clientId.length > 512) throw new Error("Client ID مطلوب (512 حرفًا كحد أقصى).");
  if (input.clientSecret && input.clientSecret.length > 4096)
    throw new Error("Client Secret طويل جدًا.");
  if (input.appId && !isCustomOAuthProviderId(input.appId) && !isApprovedAppId(input.appId)) {
    throw new Error("معرّف تطبيق OAuth غير معتمد.");
  }
  if (input.outboundEnabled === false && input.inboundEnabled !== true) {
    throw new Error("فعّل الاتصال أو الاستقبال على الأقل قبل حفظ إعداد التطبيق.");
  }
  const issuerUrl = validateProviderUrl(input.issuerUrl, "Base URL / Issuer", true);
  const metadataUrl = validateProviderUrl(input.metadataUrl, "Discovery / Metadata URL", true);
  const outboundDisabled = input.outboundEnabled === false;
  const authorizationUrl = validateProviderUrl(
    input.authorizationUrl,
    "Authorization URL",
    outboundDisabled,
  );
  const tokenUrl = validateProviderUrl(input.tokenUrl, "Token URL", outboundDisabled);
  const revocationUrl = validateProviderUrl(input.revocationUrl, "Revocation URL", true);
  if (input.tokenEndpointAuthMethod !== "none" && input.clearClientSecret && !input.clientSecret) {
    throw new Error("لا يمكن مسح Client Secret مع اختيار مصادقة تتطلب سرًا.");
  }
  return {
    ...input,
    appId: input.appId,
    name,
    clientId,
    clientSecret: input.clientSecret?.trim() || undefined,
    issuerUrl: issuerUrl ?? undefined,
    metadataUrl: metadataUrl ?? undefined,
    authorizationUrl: authorizationUrl ?? undefined,
    tokenUrl: tokenUrl ?? undefined,
    revocationUrl: revocationUrl ?? undefined,
    scopes: normalizeScopes(input.scopes),
  };
}

function isPublicAddress(address: string, family: number): boolean {
  if (family === 4) {
    const octets = address.split(".").map(Number);
    if (
      octets.length !== 4 ||
      octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    )
      return false;
    const [a = 0, b = 0, c = 0] = octets;
    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  if (family !== 6) return false;
  const normalized = address.toLowerCase().split("%", 1)[0] ?? "";
  if (
    normalized === "::" ||
    normalized === "::1" ||
    /^(fc|fd|fe[89ab]|ff)/.test(normalized) ||
    normalized.startsWith("2001:db8:")
  )
    return false;
  const mapped = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return isPublicAddress(mapped[1], 4);
  return /^[23]/.test(normalized);
}

export type OAuthDestinationResolver = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<Array<{ address: string; family: number }>>;

export async function assertPublicOAuthDestination(
  rawUrl: string,
  resolver: OAuthDestinationResolver = lookup,
): Promise<string> {
  const validated = validateProviderUrl(rawUrl, "رابط المزوّد")!;
  const hostname = new URL(validated).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (process.env["NODE_ENV"] !== "production" && ["localhost", "127.0.0.1"].includes(hostname))
    return validated;
  const family = isIP(hostname);
  const records = family
    ? [{ address: hostname, family }]
    : await resolver(hostname, { all: true, verbatim: true }).catch(() => []);
  if (
    !records.length ||
    records.some((record) => !isPublicAddress(record.address, record.family))
  ) {
    throw new Error("رابط المزوّد يجب أن يحل إلى عناوين IP عامة فقط.");
  }
  return validated;
}

export async function readOAuthResponseText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error("استجابة المزوّد أكبر من الحد المسموح.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

type CentralProviderRow = {
  id: string;
  app_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  outbound_enabled: boolean;
  inbound_enabled: boolean;
  base_url: string | null;
  metadata_url: string | null;
  authorization_url: string | null;
  token_url: string | null;
  revocation_url: string | null;
  outbound_client_id: string | null;
  token_endpoint_auth_method: OAuthTokenAuthMethod;
  allowed_scopes: string[] | null;
};

async function saveCentralOAuthProvider(
  userId: string,
  input: OAuthProviderInput,
  db: AdminDb,
): Promise<{ appId: string; secretConfigured: boolean }> {
  if (!input.appId || !isApprovedAppId(input.appId)) {
    throw new Error("اختر تطبيقًا معتمدًا من المنصة قبل حفظ الإعداد.");
  }
  const publicInfo = getApprovedAppPublicInfo(input.appId);
  const { data: prior, error: priorError } = await db
    .from("oauth_partner_providers")
    .select(
      "id, app_id, name, description, is_active, outbound_enabled, inbound_enabled, base_url, metadata_url, authorization_url, token_url, revocation_url, outbound_client_id, token_endpoint_auth_method, allowed_scopes",
    )
    .eq("app_id", input.appId)
    .maybeSingle();
  if (priorError) throw priorError;

  const { data: oldSecret, error: oldSecretError } = prior
    ? await db
        .from("oauth_partner_provider_secrets")
        .select("client_secret_ciphertext")
        .eq("provider_id", prior.id)
        .maybeSingle()
    : { data: null, error: null };
  if (oldSecretError) throw oldSecretError;
  const hasOldSecret = Boolean(oldSecret?.client_secret_ciphertext);
  const willHaveSecret = input.clearClientSecret
    ? false
    : Boolean(input.clientSecret || hasOldSecret);
  if (input.outboundEnabled !== false && input.tokenEndpointAuthMethod !== "none" && !willHaveSecret) {
    throw new Error("أدخل Client Secret أو اختر مصادقة بدون سر إذا كان المزوّد يدعمها.");
  }

  const { data: saved, error: saveError } = await db
    .from("oauth_partner_providers")
    .upsert(
      {
        ...(prior?.id ? { id: prior.id } : {}),
        app_id: input.appId,
        name: input.name,
        description: publicInfo.description,
        is_active: true,
        outbound_enabled: input.outboundEnabled !== false,
        inbound_enabled: input.inboundEnabled === true,
        base_url: input.issuerUrl ?? null,
        metadata_url: input.metadataUrl ?? null,
        authorization_url: input.authorizationUrl ?? null,
        token_url: input.tokenUrl ?? null,
        revocation_url: input.revocationUrl ?? null,
        outbound_client_id: input.outboundEnabled === false ? null : input.clientId,
        token_endpoint_auth_method: input.tokenEndpointAuthMethod,
        allowed_scopes: input.scopes,
        created_by: prior ? undefined : userId,
        updated_by: userId,
      },
      { onConflict: "app_id" },
    )
    .select("id")
    .single();
  if (saveError) throw saveError;

  let ciphertext = oldSecret?.client_secret_ciphertext ?? null;
  if (input.clearClientSecret) ciphertext = null;
  else if (input.clientSecret)
    ciphertext = await encryptOAuthSecret(input.clientSecret, await getOAuthEncryptionKey(db));
  if (ciphertext) {
    const { error } = await db
      .from("oauth_partner_provider_secrets")
      .upsert(
        { provider_id: saved.id, client_secret_ciphertext: ciphertext },
        { onConflict: "provider_id" },
      );
    if (error) throw error;
  } else if (oldSecret?.client_secret_ciphertext) {
    const { error } = await db
      .from("oauth_partner_provider_secrets")
      .update({ client_secret_ciphertext: null })
      .eq("provider_id", saved.id);
    if (error) throw error;
  }
  return { appId: input.appId, secretConfigured: Boolean(ciphertext) };
}

export async function saveOAuthProvider(
  userId: string,
  rawInput: OAuthProviderInput,
  dbArg?: AdminDb,
): Promise<{ appId: string; secretConfigured: boolean }> {
  const input = validateOAuthProviderInput(rawInput);
  const db = dbArg ?? (await getAdminDb());
  if (input.appId && isApprovedAppId(input.appId)) {
    return saveCentralOAuthProvider(userId, input, db);
  }
  const workspace = await ensureUserWorkspace(db, userId);
  const appId = input.appId ?? `custom_${crypto.randomUUID()}`;

  let prior: SavedProviderRow | null = null;
  if (input.appId) {
    const { data, error } = await db
      .from("oauth_connections")
      .select(SELECT_PROVIDER)
      .eq("workspace_id", workspace.id)
      .eq("owner_user_id", userId)
      .eq("direction", "outbound")
      .eq("app_id", appId)
      .not("provider_name", "is", null)
      .maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("لم يتم العثور على إعداد الاتصال المطلوب ضمن مساحة العمل.");
    prior = data as SavedProviderRow;
  }

  const { data: oldSecret, error: oldSecretError } = prior
    ? await db
        .from("oauth_connection_secrets")
        .select("client_secret_ciphertext")
        .eq("connection_id", prior.id)
        .maybeSingle()
    : { data: null, error: null };
  if (oldSecretError) throw oldSecretError;

  const secretChanged = Boolean(input.clientSecret || input.clearClientSecret);
  const willHaveSecret = input.clearClientSecret
    ? false
    : Boolean(input.clientSecret || oldSecret?.client_secret_ciphertext);
  if (input.tokenEndpointAuthMethod !== "none" && !willHaveSecret) {
    throw new Error("أدخل Client Secret أو اختر مصادقة بدون سر إذا كان المزوّد يدعمها.");
  }

  const changed = Boolean(
    prior &&
    (prior.provider_name !== input.name ||
      prior.issuer_url !== (input.issuerUrl ?? null) ||
      prior.metadata_url !== (input.metadataUrl ?? null) ||
      prior.authorization_url !== input.authorizationUrl ||
      prior.token_url !== input.tokenUrl ||
      prior.revocation_url !== (input.revocationUrl ?? null) ||
      prior.client_id !== input.clientId ||
      prior.token_endpoint_auth_method !== input.tokenEndpointAuthMethod ||
      JSON.stringify(prior.scopes ?? []) !== JSON.stringify(input.scopes) ||
      secretChanged),
  );

  const { data: saved, error: saveError } = await db
    .from("oauth_connections")
    .upsert(
      {
        ...(prior?.id ? { id: prior.id } : {}),
        workspace_id: workspace.id,
        owner_user_id: userId,
        app_id: appId,
        direction: "outbound",
        status:
          changed && prior?.status === "connected"
            ? "needs_reauth"
            : (prior?.status ?? "disconnected"),
        ...(changed && prior?.status === "connected"
          ? { token_expires_at: null, revoked_at: null }
          : {}),
        scopes: input.scopes,
        provider_name: input.name,
        issuer_url: input.issuerUrl ?? null,
        metadata_url: input.metadataUrl ?? null,
        authorization_url: input.authorizationUrl,
        token_url: input.tokenUrl,
        revocation_url: input.revocationUrl ?? null,
        client_id: input.clientId,
        token_endpoint_auth_method: input.tokenEndpointAuthMethod,
        pkce_method: "S256",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { onConflict: "workspace_id,owner_user_id,app_id,direction" },
    )
    .select("id")
    .single();
  if (saveError) throw saveError;

  if (changed && prior?.status === "connected") {
    const { error } = await db
      .from("oauth_connection_secrets")
      .update({ access_token_ciphertext: null, refresh_token_ciphertext: null })
      .eq("connection_id", saved.id);
    if (error) throw error;
  }

  let ciphertext = oldSecret?.client_secret_ciphertext ?? null;
  if (input.clearClientSecret) ciphertext = null;
  else if (input.clientSecret) {
    ciphertext = await encryptOAuthSecret(input.clientSecret, await getOAuthEncryptionKey(db));
  }
  if (ciphertext) {
    const { error } = await db.from("oauth_connection_secrets").upsert(
      {
        connection_id: saved.id,
        workspace_id: workspace.id,
        owner_user_id: userId,
        client_secret_ciphertext: ciphertext,
      },
      { onConflict: "connection_id" },
    );
    if (error) throw error;
  } else if (oldSecret?.client_secret_ciphertext) {
    const { error } = await db
      .from("oauth_connection_secrets")
      .update({ client_secret_ciphertext: null })
      .eq("connection_id", saved.id);
    if (error) throw error;
  }
  return { appId, secretConfigured: Boolean(ciphertext) };
}

export async function getOAuthProviderConfig(
  userId: string,
  workspaceId: string,
  appId: string,
  dbArg?: AdminDb,
): Promise<OAuthProviderConfig | null> {
  const db = dbArg ?? (await getAdminDb());
  let centralRow: CentralProviderRow | null = null;
  let centralError: unknown = null;
  try {
    const result = await db
      .from("oauth_partner_providers")
      .select(
        "id, app_id, name, description, is_active, outbound_enabled, inbound_enabled, base_url, metadata_url, authorization_url, token_url, revocation_url, outbound_client_id, token_endpoint_auth_method, allowed_scopes",
      )
      .eq("app_id", appId)
      .eq("is_active", true)
      .maybeSingle();
    centralRow = result.data as CentralProviderRow | null;
    centralError = result.error;
  } catch (error) {
    // Older deployments may not have the registry migration yet; use the legacy path below.
    centralError = error;
  }
  if (!centralError && centralRow) {
    const { data: secretRow, error: secretError } = await db
      .from("oauth_partner_provider_secrets")
      .select("client_secret_ciphertext")
      .eq("provider_id", centralRow.id)
      .maybeSingle();
    if (secretError) throw secretError;
    const clientSecret = secretRow?.client_secret_ciphertext
      ? await decryptOAuthSecret(
          secretRow.client_secret_ciphertext,
          await getOAuthEncryptionKey(db),
        )
      : null;
    return {
      appId,
      name: centralRow.name,
      description: centralRow.description ?? "",
      baseUrl: centralRow.base_url,
      metadataUrl: centralRow.metadata_url,
      clientAuthorizeUrl: centralRow.authorization_url,
      clientTokenUrl: centralRow.token_url,
      clientRevokeUrl: centralRow.revocation_url,
      outboundClientId: centralRow.outbound_client_id ?? "",
      outboundClientSecret: clientSecret,
      defaultOutboundScopes: centralRow.allowed_scopes ?? [],
      tokenEndpointAuthMethod: centralRow.token_endpoint_auth_method,
      pkceMethod: "S256",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      hasConfiguredSecret: Boolean(secretRow?.client_secret_ciphertext),
      outboundEnabled: centralRow.outbound_enabled,
      inboundEnabled: centralRow.inbound_enabled,
    };
  }
  if (!isCustomOAuthProviderId(appId)) return null;
  const { data: row, error } = await db
    .from("oauth_connections")
    .select(SELECT_PROVIDER)
    .eq("workspace_id", workspaceId)
    .eq("owner_user_id", userId)
    .eq("direction", "outbound")
    .eq("app_id", appId)
    .not("provider_name", "is", null)
    .maybeSingle();
  if (error) throw error;
  if (!row) return null;

  const { data: secretRow, error: secretError } = await db
    .from("oauth_connection_secrets")
    .select("client_secret_ciphertext")
    .eq("connection_id", row.id)
    .maybeSingle();
  if (secretError) throw secretError;
  const clientSecret = secretRow?.client_secret_ciphertext
    ? await decryptOAuthSecret(secretRow.client_secret_ciphertext, await getOAuthEncryptionKey(db))
    : null;
  return {
    appId,
    name: row.provider_name,
    description: "إعداد مزود OAuth محفوظ يدويًا لمساحة العمل.",
    baseUrl: row.issuer_url,
    metadataUrl: row.metadata_url,
    clientAuthorizeUrl: row.authorization_url,
    clientTokenUrl: row.token_url,
    clientRevokeUrl: row.revocation_url,
    outboundClientId: row.client_id,
    outboundClientSecret: clientSecret,
    defaultOutboundScopes: Array.isArray(row.scopes) ? row.scopes : [],
    tokenEndpointAuthMethod: row.token_endpoint_auth_method,
    pkceMethod: "S256",
    grantTypes: ["authorization_code", "refresh_token"],
    responseTypes: ["code"],
    hasConfiguredSecret: Boolean(secretRow?.client_secret_ciphertext),
    outboundEnabled: true,
    inboundEnabled: false,
  };
}

export async function readOAuthProviderMetadata(metadataUrl: string): Promise<{
  issuer?: string | undefined;
  authorization_endpoint?: string | undefined;
  token_endpoint?: string | undefined;
  revocation_endpoint?: string | undefined;
  scopes_supported?: string[] | undefined;
  response_types_supported?: string[] | undefined;
  grant_types_supported?: string[] | undefined;
  code_challenge_methods_supported?: string[] | undefined;
  token_endpoint_auth_methods_supported?: string[] | undefined;
}> {
  const urlString = await assertPublicOAuthDestination(metadataUrl);
  const response = await fetch(urlString, {
    headers: { accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`لم تُرجع Metadata استجابة ناجحة (HTTP ${response.status}).`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("json")) {
    throw new Error("استجابة Metadata ليست JSON.");
  }
  const text = await readOAuthResponseText(response, 512_000);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("تعذر قراءة JSON الخاص بـMetadata.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("صيغة Metadata غير صالحة.");
  }
  const metadata = value as Record<string, unknown>;
  const readString = (key: string) =>
    typeof metadata[key] === "string" ? (metadata[key] as string) : undefined;
  const readStrings = (key: string) =>
    Array.isArray(metadata[key]) && metadata[key].every((item) => typeof item === "string")
      ? (metadata[key] as string[])
      : undefined;
  return {
    issuer: readString("issuer"),
    authorization_endpoint: readString("authorization_endpoint"),
    token_endpoint: readString("token_endpoint"),
    revocation_endpoint: readString("revocation_endpoint"),
    scopes_supported: readStrings("scopes_supported"),
    response_types_supported: readStrings("response_types_supported"),
    grant_types_supported: readStrings("grant_types_supported"),
    code_challenge_methods_supported: readStrings("code_challenge_methods_supported"),
    token_endpoint_auth_methods_supported: readStrings("token_endpoint_auth_methods_supported"),
  };
}

export async function probeOAuthProvider(input: {
  authorizationUrl: string;
  tokenUrl: string;
  revocationUrl?: string | undefined;
}): Promise<{
  ok: boolean;
  checks: { endpoint: string; status: number | null; reachable: boolean }[];
}> {
  const endpoints = [
    ["Authorization", input.authorizationUrl],
    ["Token", input.tokenUrl],
    ...(input.revocationUrl ? [["Revocation", input.revocationUrl] as const] : []),
  ] as const;
  const checks = await Promise.all(
    endpoints.map(async ([endpoint, rawUrl]) => {
      const endpointUrl = await assertPublicOAuthDestination(rawUrl);
      try {
        const response = await fetch(endpointUrl, {
          method: "GET",
          headers: { accept: "application/json, text/html;q=0.8" },
          redirect: "manual",
          signal: AbortSignal.timeout(6_000),
        });
        return {
          endpoint,
          status: response.status,
          reachable: response.status >= 200 && response.status < 500 && response.status !== 404,
        };
      } catch {
        return { endpoint, status: null, reachable: false };
      }
    }),
  );
  return { ok: checks.every((check) => check.reachable), checks };
}

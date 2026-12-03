import {
  APPROVED_APP_IDS,
  isApprovedAppId,
  isCustomOAuthProviderId,
  type ApprovedAppId,
  type IntegrationStatus,
  type IntegrationSummary,
} from "./apps";
import {
  decryptOAuthSecret,
  encryptOAuthSecret,
  generatePkcePair,
  randomBase64Url,
  sha256Hex,
} from "./crypto";
import {
  getApprovedAppConfig,
  getOAuthEncryptionKey,
  normalizeExactRedirectUri,
} from "./registry.server";
import {
  ensureUserWorkspace,
  getAdminDb,
  logOAuthAuditEvent,
  type AdminDb,
} from "./workspace.server";
import {
  assertPublicOAuthDestination,
  getOAuthProviderConfig,
  readOAuthResponseText,
  type OAuthDestinationResolver,
  type OAuthProviderConfig,
} from "./providers.server";

export const CLIENT_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

type ConnectionRow = {
  id: string;
  app_id: string;
  direction: "inbound" | "outbound";
  status: IntegrationStatus;
  connected_at: string | null;
  last_refreshed_at: string | null;
  provider_name?: string | null;
  issuer_url?: string | null;
  metadata_url?: string | null;
  authorization_url?: string | null;
  token_url?: string | null;
  revocation_url?: string | null;
  client_id?: string | null;
  token_endpoint_auth_method?: "client_secret_basic" | "client_secret_post" | "none" | null;
  scopes?: string[];
};

export async function resolveOutboundConfig(
  userId: string,
  workspaceId: string,
  appId: string,
  db: AdminDb,
): Promise<OAuthProviderConfig | null> {
  if (isApprovedAppId(appId)) {
    const centralConfig = await getOAuthProviderConfig(userId, workspaceId, appId, db);
    if (centralConfig) return centralConfig;
    const config = getApprovedAppConfig(appId);
    return {
      appId,
      name: config.name,
      description: config.description,
      baseUrl: config.baseUrl,
      metadataUrl: null,
      clientAuthorizeUrl: config.clientAuthorizeUrl,
      clientTokenUrl: config.clientTokenUrl,
      clientRevokeUrl: config.clientRevokeUrl,
      outboundClientId: config.outboundClientId,
      outboundClientSecret: config.outboundClientSecret,
      defaultOutboundScopes: [...config.defaultOutboundScopes],
      tokenEndpointAuthMethod: config.outboundClientSecret ? "client_secret_post" : "none",
      pkceMethod: "S256",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      hasConfiguredSecret: Boolean(config.outboundClientSecret),
      outboundEnabled: true,
      inboundEnabled: true,
    };
  }
  return getOAuthProviderConfig(userId, workspaceId, appId, db);
}

function applyTokenEndpointAuth(
  form: URLSearchParams,
  headers: Record<string, string>,
  config: OAuthProviderConfig,
): void {
  if (config.tokenEndpointAuthMethod === "client_secret_basic") {
    if (!config.outboundClientSecret) throw new Error("oauth_client_secret_missing");
    const encodeForm = (value: string) =>
      new URLSearchParams([["v", value]]).toString().slice("v=".length);
    const encoded = `${encodeForm(config.outboundClientId)}:${encodeForm(config.outboundClientSecret)}`;
    headers["authorization"] = `Basic ${btoa(encoded)}`;
    form.delete("client_id");
    form.delete("client_secret");
  } else {
    form.set("client_id", config.outboundClientId);
    if (config.tokenEndpointAuthMethod === "client_secret_post" && config.outboundClientSecret) {
      form.set("client_secret", config.outboundClientSecret);
    } else {
      form.delete("client_secret");
    }
  }
}

export async function listWorkspaceIntegrations(
  userId: string,
  dbArg?: AdminDb,
): Promise<IntegrationSummary[]> {
  const db = dbArg ?? (await getAdminDb());
  const workspace = await ensureUserWorkspace(db, userId);
  const { data: rows, error } = await db
    .from("oauth_connections")
    .select("*")
    .eq("workspace_id", workspace.id)
    .eq("owner_user_id", userId);
  if (error) throw error;

  const list = (rows ?? []) as ConnectionRow[];
  const integrations = APPROVED_APP_IDS.map(async (appId): Promise<IntegrationSummary | null> => {
    const centralConfig = await getOAuthProviderConfig(userId, workspace.id, appId, db);
    const legacyConfig = getApprovedAppConfig(appId);
    const config: OAuthProviderConfig = centralConfig ?? {
      appId,
      name: legacyConfig.name,
      description: legacyConfig.description,
      baseUrl: legacyConfig.baseUrl,
      metadataUrl: null,
      clientAuthorizeUrl: legacyConfig.clientAuthorizeUrl,
      clientTokenUrl: legacyConfig.clientTokenUrl,
      clientRevokeUrl: legacyConfig.clientRevokeUrl,
      outboundClientId: legacyConfig.outboundClientId,
      outboundClientSecret: legacyConfig.outboundClientSecret,
      defaultOutboundScopes: [...legacyConfig.defaultOutboundScopes],
      tokenEndpointAuthMethod: legacyConfig.outboundClientSecret ? "client_secret_post" : "none",
      pkceMethod: "S256",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      hasConfiguredSecret: Boolean(legacyConfig.outboundClientSecret),
      outboundEnabled: true,
      inboundEnabled: legacyConfig.allowedRedirectUris.length > 0,
    };
    const outboundReady = Boolean(
      config.outboundEnabled &&
      config.clientAuthorizeUrl &&
      config.clientTokenUrl &&
      config.baseUrl &&
      (config.outboundClientSecret || config.tokenEndpointAuthMethod === "none"),
    );
    if (!outboundReady && !config.inboundEnabled) return null;
    const appRows = list.filter((row) => row.app_id === appId);
    const outboundRows = appRows.filter((row) => row.direction === "outbound");
    const inboundRows = appRows.filter((row) => row.direction === "inbound");
    const statusFor = (rows: ConnectionRow[]): IntegrationStatus =>
      rows.some((row) => row.status === "connected")
        ? "connected"
        : rows.some((row) => row.status === "needs_reauth")
          ? "needs_reauth"
          : "disconnected";
    const outboundStatus = statusFor(outboundRows);
    const inboundStatus = statusFor(inboundRows);
    const status: IntegrationStatus = outboundStatus;

    const latest = (rows: ConnectionRow[], field: "connected_at" | "last_refreshed_at") =>
      rows
        .filter((row) => row.status === "connected")
        .map((row) => row[field])
        .filter((val): val is string => Boolean(val))
        .sort()
        .at(-1) ?? null;
    const latestConnectedAt = latest(outboundRows, "connected_at");
    const inboundConnectedAt = latest(inboundRows, "connected_at");
    const latestRefreshedAt = latest(outboundRows, "last_refreshed_at");

    return {
      appId,
      name: config.name,
      description: config.description,
      tasks:
        appId === "modrator"
          ? ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة العملاء"]
          : appId === "dafter"
            ? ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة المنتجات"]
            : ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة حالات الشحن"],
      clientConfig: {
        baseUrl: config.baseUrl,
        metadataUrl: null,
        authorizationUrl: config.clientAuthorizeUrl,
        tokenUrl: config.clientTokenUrl,
        revocationUrl: config.clientRevokeUrl,
        clientId: config.outboundClientId,
        clientSecretConfigured: Boolean(config.outboundClientSecret),
        scopes: [...config.defaultOutboundScopes],
        pkceMethod: "S256",
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: config.outboundClientSecret ? "client_secret_post" : "none",
      },
      status,
      outboundStatus,
      inboundStatus,
      connectedAt: latestConnectedAt,
      lastRefreshedAt: latestRefreshedAt,
      outboundConnectedAt: latestConnectedAt,
      inboundConnectedAt,
      outboundEnabled: config.outboundEnabled,
      inboundEnabled: config.inboundEnabled,
      canConnect: outboundReady,
      // Receiving is initiated by the partner OAuth client; the button exposes its status and disconnect action.
      canReceive: config.inboundEnabled,
    };
  });
  const resolvedIntegrations = (await Promise.all(integrations)).filter(
    (summary): summary is IntegrationSummary => summary !== null,
  );

  // Active OAuth Server clients are already approved by an administrator for inbound access.
  // Expose them to the account owner even when no outbound partner registry row exists.
  const { data: inboundApps, error: inboundAppsError } = await db
    .from("oauth_server_clients")
    .select("app_id, name, description, allowed_scopes, is_active")
    .eq("is_active", true)
    .limit(100);
  if (inboundAppsError) throw inboundAppsError;
  for (const app of inboundApps ?? []) {
    const appId = String(app.app_id);
    if (resolvedIntegrations.some((item) => item.appId === appId)) continue;
    const inboundRows = list.filter((row) => row.app_id === appId && row.direction === "inbound");
    const inboundStatus: IntegrationStatus = inboundRows.some((row) => row.status === "connected")
      ? "connected"
      : inboundRows.some((row) => row.status === "needs_reauth")
        ? "needs_reauth"
        : "disconnected";
    const inboundConnectedAt = inboundRows
      .filter((row) => row.status === "connected")
      .map((row) => row.connected_at)
      .filter((value): value is string => Boolean(value))
      .sort()
      .at(-1) ?? null;
    const scopes = Array.isArray(app.allowed_scopes) ? app.allowed_scopes.map(String) : [];
    resolvedIntegrations.push({
      appId,
      name: String(app.name),
      description: String(app.description ?? "تطبيق معتمد لاستقبال البيانات من حسابك."),
      tasks: ["استقبال البيانات المصرح بها", "إدارة الاتصال الوارد"],
      clientConfig: {
        baseUrl: null,
        metadataUrl: null,
        authorizationUrl: null,
        tokenUrl: null,
        revocationUrl: null,
        clientId: "",
        clientSecretConfigured: false,
        scopes,
        pkceMethod: "S256",
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod: "none",
      },
      status: inboundStatus,
      outboundStatus: "disconnected",
      inboundStatus,
      connectedAt: inboundConnectedAt,
      lastRefreshedAt: null,
      outboundConnectedAt: null,
      inboundConnectedAt,
      outboundEnabled: false,
      inboundEnabled: true,
      canConnect: false,
      canReceive: true,
    });
  }

  // Keep legacy custom provider summaries for administrative compatibility only.
  const customRows = list.filter(
    (row) => row.direction === "outbound" && isCustomOAuthProviderId(row.app_id),
  );
  const customIds = customRows.map((row) => row.id).filter(Boolean);
  const configuredSecretIds = new Set<string>();
  if (customIds.length) {
    const { data: secretRows, error: secretError } = await db
      .from("oauth_connection_secrets")
      .select("connection_id")
      .in("connection_id", customIds)
      .not("client_secret_ciphertext", "is", null);
    if (secretError) throw secretError;
    for (const secret of secretRows ?? []) configuredSecretIds.add(secret.connection_id);
  }
  for (const row of customRows) {
    if (!row.provider_name) continue;
    const hasSecret = configuredSecretIds.has(row.id);
    const scopes = Array.isArray(row.scopes) ? row.scopes : [];
    resolvedIntegrations.push({
      appId: row.app_id,
      name: row.provider_name,
      description: "مزود OAuth محفوظ ضمن مساحة العمل.",
      tasks: ["نقل البيانات المصرح بها", "تحديث الحالات"],
      clientConfig: {
        baseUrl: row.issuer_url ?? null,
        metadataUrl: row.metadata_url ?? null,
        authorizationUrl: row.authorization_url ?? null,
        tokenUrl: row.token_url ?? null,
        revocationUrl: row.revocation_url ?? null,
        clientId: row.client_id ?? "",
        clientSecretConfigured: hasSecret,
        scopes,
        pkceMethod: "S256",
        grantTypes: ["authorization_code", "refresh_token"],
        responseTypes: ["code"],
        tokenEndpointAuthMethod:
          row.token_endpoint_auth_method ?? (hasSecret ? "client_secret_post" : "none"),
      },
      status: row.status,
      outboundStatus: row.status,
      inboundStatus: "disconnected",
      connectedAt: row.connected_at,
      lastRefreshedAt: row.last_refreshed_at,
      outboundConnectedAt: row.connected_at,
      inboundConnectedAt: null,
      outboundEnabled: true,
      inboundEnabled: false,
      canConnect: Boolean(
        row.authorization_url &&
        row.token_url &&
        row.client_id &&
        (hasSecret || row.token_endpoint_auth_method === "none"),
      ),
      canReceive: false,
    });
  }

  // User-facing integrations intentionally filter these legacy rows in the component.
  return resolvedIntegrations;
}

export async function startOutboundOAuth(
  params: { userId: string; appId: string; redirectUri: string },
  dbArg?: AdminDb,
): Promise<
  { ok: true; authorizeUrl: string; state: string } | { ok: false; code: string; message: string }
> {
  if (!isApprovedAppId(params.appId) && !isCustomOAuthProviderId(params.appId)) {
    return { ok: false, code: "unapproved_app", message: "معرّف مزود OAuth غير صالح." };
  }
  const db = dbArg ?? (await getAdminDb());
  const workspace = await ensureUserWorkspace(db, params.userId);
  const config = await resolveOutboundConfig(params.userId, workspace.id, params.appId, db);
  if (
    !config?.outboundEnabled ||
    !config.clientAuthorizeUrl ||
    !config.clientTokenUrl ||
    !config.outboundClientId
  ) {
    return {
      ok: false,
      code: "app_not_configured",
      message: `إعدادات الربط الخاصة بمزود OAuth غير مكتملة أو غير مفعّلة.`,
    };
  }

  const redirectUri = normalizeExactRedirectUri(params.redirectUri);
  if (!redirectUri) {
    return { ok: false, code: "invalid_origin", message: "تعذر تحديد رابط العودة الآمن." };
  }

  const encKey = await getOAuthEncryptionKey(db);

  const state = randomBase64Url(32);
  const stateHash = await sha256Hex(state);
  const pkce = await generatePkcePair();
  const verifierCiphertext = await encryptOAuthSecret(pkce.codeVerifier, encKey);
  const expiresAt = new Date(Date.now() + CLIENT_STATE_TTL_SECONDS * 1000).toISOString();

  const { error } = await db.from("oauth_client_states").insert({
    workspace_id: workspace.id,
    owner_user_id: params.userId,
    app_id: config.appId,
    state_hash: stateHash,
    code_verifier_ciphertext: verifierCiphertext,
    redirect_uri: redirectUri,
    scopes: [...config.defaultOutboundScopes],
    expires_at: expiresAt,
  });
  if (error) throw error;

  await logOAuthAuditEvent(db, {
    workspaceId: workspace.id,
    ownerUserId: params.userId,
    actorUserId: params.userId,
    appId: config.appId,
    direction: "outbound",
    eventType: "outbound_oauth_started",
  });

  const authorizeUrl = new URL(config.clientAuthorizeUrl);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", config.outboundClientId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("scope", config.defaultOutboundScopes.join(" "));
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", pkce.codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  return { ok: true, authorizeUrl: authorizeUrl.toString(), state };
}

type TokenExchangeResponse = {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  scope?: unknown;
  workspace_id?: unknown;
};

export async function completeOutboundOAuth(
  params: {
    userId: string;
    code?: string | null;
    state?: string | null;
    error?: string | null;
  },
  deps?: { db?: AdminDb; fetchImpl?: typeof fetch; lookupImpl?: OAuthDestinationResolver },
): Promise<
  { ok: true; appId: string; appName: string } | { ok: false; code: string; message: string }
> {
  const state = params.state?.trim() ?? "";
  if (state.length < 8) {
    return { ok: false, code: "invalid_state", message: "جلسة الربط غير صالحة." };
  }

  const db = deps?.db ?? (await getAdminDb());
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const stateHash = await sha256Hex(state);
  const nowIso = new Date().toISOString();

  // Atomic CSRF + user-bound state consumption
  const { data: stateRow, error: stateErr } = await db
    .from("oauth_client_states")
    .update({ consumed_at: nowIso })
    .eq("state_hash", stateHash)
    .eq("owner_user_id", params.userId)
    .is("consumed_at", null)
    .select("*")
    .maybeSingle();
  if (stateErr) throw stateErr;

  if (!stateRow || Date.parse(stateRow.expires_at) <= Date.now()) {
    return {
      ok: false,
      code: "invalid_or_expired_state",
      message: "انتهت صلاحية جلسة الربط أو لم تعد صالحة. يرجى المحاولة مرة أخرى.",
    };
  }

  if (!isApprovedAppId(stateRow.app_id) && !isCustomOAuthProviderId(stateRow.app_id)) {
    return { ok: false, code: "unapproved_app", message: "معرّف مزود OAuth غير صالح." };
  }

  const config = await resolveOutboundConfig(
    params.userId,
    stateRow.workspace_id,
    stateRow.app_id,
    db,
  );
  if (!config) return { ok: false, code: "provider_not_found", message: "إعداد المزود غير موجود." };
  if (params.error) {
    await logOAuthAuditEvent(db, {
      workspaceId: stateRow.workspace_id,
      ownerUserId: params.userId,
      actorUserId: params.userId,
      appId: config.appId,
      direction: "outbound",
      eventType: "outbound_oauth_denied",
      metadata: { error: params.error.slice(0, 64) },
    });
    return {
      ok: false,
      code: "access_denied",
      message: `تم إلغاء عملية الربط مع ${config.name}.`,
    };
  }

  const code = params.code?.trim() ?? "";
  if (!code || !config.clientTokenUrl) {
    return {
      ok: false,
      code: "invalid_callback",
      message: "تعذر إتمام الربط. يرجى إعادة المحاولة.",
    };
  }

  const encKey = await getOAuthEncryptionKey(db);
  const codeVerifier = await decryptOAuthSecret(stateRow.code_verifier_ciphertext, encKey);

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: stateRow.redirect_uri,
    code_verifier: codeVerifier,
  });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    accept: "application/json",
  };
  applyTokenEndpointAuth(form, headers, config);

  let response: Response;
  try {
    const safeTokenUrl = await assertPublicOAuthDestination(
      config.clientTokenUrl,
      deps?.lookupImpl,
    );
    response = await fetchImpl(safeTokenUrl, {
      method: "POST",
      headers,
      body: form.toString(),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return {
      ok: false,
      code: "token_exchange_unreachable",
      message: `تعذر التواصل مع ${config.name} لإتمام الربط.`,
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      code: "token_exchange_failed",
      message: `تعذر التحقق من الاتصال مع ${config.name}. يرجى المحاولة مرة أخرى.`,
    };
  }

  let responseText: string;
  try {
    responseText = await readOAuthResponseText(response, 256_000);
  } catch {
    return {
      ok: false,
      code: "invalid_token_response",
      message: `استجابة غير صالحة من ${config.name}.`,
    };
  }
  let payload: TokenExchangeResponse | null = null;
  try {
    payload = JSON.parse(responseText) as TokenExchangeResponse;
  } catch {
    // A non-JSON OAuth token response is not usable.
  }
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token.trim()) {
    return {
      ok: false,
      code: "invalid_token_response",
      message: `استجابة غير صالحة من ${config.name}.`,
    };
  }

  const expiresIn =
    typeof payload.expires_in === "number" &&
    Number.isFinite(payload.expires_in) &&
    payload.expires_in > 0
      ? Math.min(payload.expires_in, 365 * 24 * 3600)
      : 3600;
  const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
  const grantedScopes =
    typeof payload.scope === "string" && payload.scope.trim()
      ? payload.scope.trim().split(/\s+/)
      : Array.isArray(stateRow.scopes)
        ? stateRow.scopes
        : ["integration.connect"];

  const accessCiphertext = await encryptOAuthSecret(payload.access_token, encKey);
  const refreshCiphertext =
    typeof payload.refresh_token === "string" && payload.refresh_token.trim()
      ? await encryptOAuthSecret(payload.refresh_token, encKey)
      : null;

  const { data: connection, error: connErr } = await db
    .from("oauth_connections")
    .upsert(
      {
        workspace_id: stateRow.workspace_id,
        owner_user_id: params.userId,
        app_id: config.appId,
        direction: "outbound",
        status: "connected",
        scopes: grantedScopes,
        external_account_ref:
          typeof payload.workspace_id === "string" ? payload.workspace_id.slice(0, 120) : null,
        token_expires_at: tokenExpiresAt,
        connected_at: nowIso,
        last_refreshed_at: nowIso,
        revoked_at: null,
      },
      { onConflict: "workspace_id,owner_user_id,app_id,direction" },
    )
    .select("id")
    .single();
  if (connErr) throw connErr;

  const { error: secretErr } = await db.from("oauth_connection_secrets").upsert(
    {
      connection_id: connection.id,
      workspace_id: stateRow.workspace_id,
      owner_user_id: params.userId,
      access_token_ciphertext: accessCiphertext,
      refresh_token_ciphertext: refreshCiphertext,
    },
    { onConflict: "connection_id" },
  );
  if (secretErr) throw secretErr;

  await logOAuthAuditEvent(db, {
    workspaceId: stateRow.workspace_id,
    ownerUserId: params.userId,
    actorUserId: params.userId,
    appId: config.appId,
    direction: "outbound",
    eventType: "outbound_oauth_connected",
    metadata: { scopes: grantedScopes },
  });

  return { ok: true, appId: config.appId, appName: config.name };
}

export async function refreshOutboundConnection(
  params: { workspaceId: string; ownerUserId: string; appId: string },
  deps?: { db?: AdminDb; fetchImpl?: typeof fetch; lookupImpl?: OAuthDestinationResolver },
): Promise<{ ok: true; accessToken: string } | { ok: false; code: string }> {
  const db = deps?.db ?? (await getAdminDb());
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const config = await resolveOutboundConfig(
    params.ownerUserId,
    params.workspaceId,
    params.appId,
    db,
  );
  if (!config?.clientTokenUrl) return { ok: false, code: "app_not_configured" };

  const { data: conn } = await db
    .from("oauth_connections")
    .select("id, status")
    .eq("workspace_id", params.workspaceId)
    .eq("owner_user_id", params.ownerUserId)
    .eq("app_id", params.appId)
    .eq("direction", "outbound")
    .maybeSingle();
  if (!conn || conn.status !== "connected") return { ok: false, code: "not_connected" };

  const { data: secretRow } = await db
    .from("oauth_connection_secrets")
    .select("refresh_token_ciphertext")
    .eq("connection_id", conn.id)
    .maybeSingle();
  if (!secretRow?.refresh_token_ciphertext) return { ok: false, code: "missing_refresh_token" };

  const encKey = await getOAuthEncryptionKey(db);
  const refreshToken = await decryptOAuthSecret(secretRow.refresh_token_ciphertext, encKey);
  const form = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
    accept: "application/json",
  };
  applyTokenEndpointAuth(form, headers, config);

  const response = await assertPublicOAuthDestination(config.clientTokenUrl, deps?.lookupImpl)
    .then((safeUrl) =>
      fetchImpl(safeUrl, {
        method: "POST",
        headers,
        body: form.toString(),
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      }),
    )
    .catch(() => null);

  if (!response || !response.ok) {
    if (response && (response.status === 400 || response.status === 401)) {
      await db.from("oauth_connections").update({ status: "needs_reauth" }).eq("id", conn.id);
    }
    return { ok: false, code: "refresh_failed" };
  }

  let responseText: string;
  try {
    responseText = await readOAuthResponseText(response, 256_000);
  } catch {
    return { ok: false, code: "invalid_token_response" };
  }
  let payload: TokenExchangeResponse | null = null;
  try {
    payload = JSON.parse(responseText) as TokenExchangeResponse;
  } catch {
    // A non-JSON OAuth token response is not usable.
  }
  if (!payload || typeof payload.access_token !== "string" || !payload.access_token.trim()) {
    return { ok: false, code: "invalid_token_response" };
  }

  const expiresIn =
    typeof payload.expires_in === "number" &&
    Number.isFinite(payload.expires_in) &&
    payload.expires_in > 0
      ? Math.min(payload.expires_in, 365 * 24 * 3600)
      : 3600;
  const nowIso = new Date().toISOString();
  const tokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
  const nextRefreshCipher =
    typeof payload.refresh_token === "string" && payload.refresh_token.trim()
      ? await encryptOAuthSecret(payload.refresh_token, encKey)
      : secretRow.refresh_token_ciphertext;

  await db
    .from("oauth_connection_secrets")
    .update({
      access_token_ciphertext: await encryptOAuthSecret(payload.access_token, encKey),
      refresh_token_ciphertext: nextRefreshCipher,
    })
    .eq("connection_id", conn.id);

  await db
    .from("oauth_connections")
    .update({ token_expires_at: tokenExpiresAt, last_refreshed_at: nowIso })
    .eq("id", conn.id);

  await logOAuthAuditEvent(db, {
    workspaceId: params.workspaceId,
    ownerUserId: params.ownerUserId,
    appId: params.appId,
    direction: "outbound",
    eventType: "outbound_tokens_refreshed",
  });

  return { ok: true, accessToken: payload.access_token };
}

export async function getValidOutboundAccessToken(
  params: { workspaceId: string; ownerUserId: string; appId: string },
  deps?: { db?: AdminDb; fetchImpl?: typeof fetch; lookupImpl?: OAuthDestinationResolver },
): Promise<{ ok: true; accessToken: string } | { ok: false; code: string }> {
  const db = deps?.db ?? (await getAdminDb());
  const { data: conn } = await db
    .from("oauth_connections")
    .select("id, status, token_expires_at")
    .eq("workspace_id", params.workspaceId)
    .eq("owner_user_id", params.ownerUserId)
    .eq("app_id", params.appId)
    .eq("direction", "outbound")
    .maybeSingle();
  if (!conn || conn.status !== "connected") return { ok: false, code: "not_connected" };

  const expMs = conn.token_expires_at ? Date.parse(conn.token_expires_at) : 0;
  if (expMs > Date.now() + 60_000) {
    const { data: secretRow } = await db
      .from("oauth_connection_secrets")
      .select("access_token_ciphertext")
      .eq("connection_id", conn.id)
      .maybeSingle();
    if (!secretRow?.access_token_ciphertext) return { ok: false, code: "missing_access_token" };
    const accessToken = await decryptOAuthSecret(
      secretRow.access_token_ciphertext,
      await getOAuthEncryptionKey(db),
    );
    return { ok: true, accessToken };
  }
  return refreshOutboundConnection(params, deps);
}

export async function disconnectAppIntegration(
  params: { userId: string; appId: string; direction?: "inbound" | "outbound" },
  deps?: { db?: AdminDb; fetchImpl?: typeof fetch; lookupImpl?: OAuthDestinationResolver },
): Promise<{ ok: true; appId: string } | { ok: false; code: string; message: string }> {
  const isInboundServerClient = /^partner_[A-Za-z0-9_-]{8,}$/i.test(params.appId);
  if (!isApprovedAppId(params.appId) && !isCustomOAuthProviderId(params.appId) && !isInboundServerClient) {
    return { ok: false, code: "unapproved_app", message: "معرّف مزود OAuth غير صالح." };
  }

  const db = deps?.db ?? (await getAdminDb());
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const workspace = await ensureUserWorkspace(db, params.userId);
  const direction = params.direction ?? "outbound";
  const nowIso = new Date().toISOString();

  if (direction === "inbound") {
    const { error: tokenError } = await db
      .from("oauth_server_tokens")
      .update({ revoked_at: nowIso })
      .eq("workspace_id", workspace.id)
      .eq("owner_user_id", params.userId)
      .eq("app_id", params.appId)
      .is("revoked_at", null);
    if (tokenError) throw tokenError;
    const { error: connectionError } = await db
      .from("oauth_connections")
      .update({ status: "disconnected", revoked_at: nowIso })
      .eq("workspace_id", workspace.id)
      .eq("owner_user_id", params.userId)
      .eq("app_id", params.appId)
      .eq("direction", "inbound");
    if (connectionError) throw connectionError;
    await logOAuthAuditEvent(db, {
      workspaceId: workspace.id,
      ownerUserId: params.userId,
      actorUserId: params.userId,
      appId: params.appId,
      direction: "inbound",
      eventType: "integration_disconnected",
    });
    return { ok: true, appId: params.appId };
  }

  const config = await resolveOutboundConfig(params.userId, workspace.id, params.appId, db);
  if (!config) return { ok: false, code: "provider_not_found", message: "إعداد المزود غير موجود." };

  // 1. Revoke & wipe outbound client secrets if present
  const { data: outboundConn } = await db
    .from("oauth_connections")
    .select("id, app_id, provider_name")
    .eq("workspace_id", workspace.id)
    .eq("owner_user_id", params.userId)
    .eq("app_id", config.appId)
    .eq("direction", "outbound")
    .maybeSingle();

  if (outboundConn) {
    const { data: secretRow } = await db
      .from("oauth_connection_secrets")
      .select("access_token_ciphertext, refresh_token_ciphertext")
      .eq("connection_id", outboundConn.id)
      .maybeSingle();

    if (
      secretRow &&
      config.clientRevokeUrl &&
      (secretRow.refresh_token_ciphertext || secretRow.access_token_ciphertext)
    ) {
      try {
        const encKey = await getOAuthEncryptionKey(db);
        const tokenToRevoke = secretRow.refresh_token_ciphertext
          ? await decryptOAuthSecret(secretRow.refresh_token_ciphertext, encKey)
          : await decryptOAuthSecret(secretRow.access_token_ciphertext, encKey);
        const form = new URLSearchParams({ token: tokenToRevoke });
        const headers: Record<string, string> = {
          "content-type": "application/x-www-form-urlencoded",
        };
        applyTokenEndpointAuth(form, headers, config);
        const safeRevokeUrl = await assertPublicOAuthDestination(
          config.clientRevokeUrl,
          deps?.lookupImpl,
        );
        await fetchImpl(safeRevokeUrl, {
          method: "POST",
          headers,
          body: form.toString(),
          redirect: "manual",
          signal: AbortSignal.timeout(5_000),
        }).catch(() => undefined);
      } catch {
        // Best-effort remote revoke; local wipe always completes
      }
    }

    if (isCustomOAuthProviderId(params.appId)) {
      await db
        .from("oauth_connection_secrets")
        .update({ access_token_ciphertext: null, refresh_token_ciphertext: null })
        .eq("connection_id", outboundConn.id);
    } else {
      await db.from("oauth_connection_secrets").delete().eq("connection_id", outboundConn.id);
    }
    await db
      .from("oauth_connections")
      .update({ status: "disconnected", revoked_at: nowIso, token_expires_at: null })
      .eq("id", outboundConn.id);
  }

  await logOAuthAuditEvent(db, {
    workspaceId: workspace.id,
    ownerUserId: params.userId,
    actorUserId: params.userId,
    appId: config.appId,
    direction: "outbound",
    eventType: "integration_disconnected",
  });

  return { ok: true, appId: config.appId };
}

import assert from "node:assert/strict";
import { test } from "vitest";
import {
  computePkceS256Challenge,
  decryptOAuthSecret,
  encryptOAuthSecret,
  generatePkcePair,
  parseBasicAuthHeader,
  sha256Hex,
  verifyPkceS256,
} from "./crypto";
import {
  findApprovedAppByServerClientId,
  getApprovedAppConfig,
  getOAuthEncryptionKey,
  getOAuthEncryptionKeyStatus,
  isRedirectUriAllowed,
  validateRequestedScopes,
} from "./registry.server";
import {
  exchangeAuthorizationCode,
  introspectServerToken,
  issueAuthorizationCode,
  refreshServerToken,
  revokeServerToken,
  validateAuthorizationRequest,
  verifyOAuthAccessToken,
} from "./server.server";
import {
  completeOutboundOAuth,
  disconnectAppIntegration,
  getValidOutboundAccessToken,
  listWorkspaceIntegrations,
  startOutboundOAuth,
} from "./client.server";
import {
  getOAuthClientCallbackUrl,
  getOAuthServerMetadata,
  resolveOAuthIssuer,
} from "./metadata.server";
import { createManagedOAuthClient, initializeOAuthEncryptionKey } from "./admin.server";
import {
  assertPublicOAuthDestination,
  getOAuthProviderConfig,
  saveOAuthProvider,
} from "./providers.server";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

function createInMemoryOAuthDb() {
  const tables: Record<string, Row[]> = {
    workspaces: [],
    workspace_members: [],
    profiles: [],
    oauth_connections: [],
    oauth_connection_secrets: [],
    oauth_client_states: [],
    oauth_authorization_codes: [],
    oauth_server_tokens: [],
    oauth_server_clients: [],
    oauth_audit_events: [],
  };
  let vaultReady = false;
  let vaultKey: string | null = null;

  const makeBuilder = (tableName: string) => {
    const rows = tables[tableName]!;
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row | null = null;
    let upsertConflict: string | null = null;
    const filters: Array<(row: Row) => boolean> = [];

    const applyFilters = (list: Row[]) => list.filter((r) => filters.every((fn) => fn(r)));

    const execute = () => {
      if (op === "insert" && payload) {
        const next = {
          id: payload["id"] ?? crypto.randomUUID(),
          token_family_id: payload["token_family_id"] ?? crypto.randomUUID(),
          created_at: new Date().toISOString(),
          ...payload,
        };
        rows.push(next);
        return { data: [next], error: null };
      }
      if (op === "upsert" && payload) {
        const keys = (upsertConflict ?? "id").split(",").map((k) => k.trim());
        const existing = rows.find((r) => keys.every((k) => r[k] === payload![k]));
        if (existing) {
          Object.assign(existing, payload);
          return { data: [existing], error: null };
        }
        const next = {
          id: payload["id"] ?? crypto.randomUUID(),
          created_at: new Date().toISOString(),
          ...payload,
        };
        rows.push(next);
        return { data: [next], error: null };
      }
      if (op === "update" && payload) {
        const matched = applyFilters(rows);
        for (const r of matched) Object.assign(r, payload);
        return { data: matched, error: null };
      }
      if (op === "delete") {
        const matched = applyFilters(rows);
        for (const m of matched) {
          const idx = rows.indexOf(m);
          if (idx >= 0) rows.splice(idx, 1);
        }
        return { data: matched, error: null };
      }
      return { data: applyFilters(rows), error: null };
    };

    const builder: any = {
      select() {
        return builder;
      },
      insert(data: Row) {
        op = "insert";
        payload = data;
        return builder;
      },
      upsert(data: Row, opts?: { onConflict?: string }) {
        op = "upsert";
        payload = data;
        upsertConflict = opts?.onConflict ?? null;
        return builder;
      },
      update(data: Row) {
        op = "update";
        payload = data;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      not(col: string, operator: string, val: unknown) {
        filters.push((r) => (operator === "is" && val === null ? r[col] != null : true));
        return builder;
      },
      in(col: string, values: unknown[]) {
        filters.push((r) => values.includes(r[col]));
        return builder;
      },
      or(expr: string) {
        const parts = expr.split(",").map((part) => {
          const [col, cmp, ...rest] = part.split(".");
          return { col: col!, cmp: cmp!, val: rest.join(".") };
        });
        filters.push((r) => parts.some((p) => p.cmp === "eq" && r[p.col] === p.val));
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      maybeSingle() {
        const res = execute();
        return Promise.resolve({ data: res.data[0] ?? null, error: res.error });
      },
      single() {
        const res = execute();
        return Promise.resolve({
          data: res.data[0] ?? null,
          error: res.data[0] ? null : { message: "not_found" },
        });
      },
      then(resolve: any, reject: any) {
        return Promise.resolve(execute()).then(resolve, reject);
      },
    };
    return builder;
  };

  tables["workspaces"]!.push({ id: "workspace-a", owner_id: USER_A });
  tables["workspaces"]!.push({ id: "workspace-b", owner_id: USER_B });
  tables["profiles"]!.push({ id: USER_A, active_workspace_id: "workspace-a" });
  tables["profiles"]!.push({ id: USER_B, active_workspace_id: "workspace-b" });

  return {
    tables,
    async rpc(name: string) {
      if (name === "oauth_encryption_key_ready") return { data: vaultReady, error: null };
      if (name === "oauth_get_encryption_key") return { data: vaultKey, error: null };
      if (name === "oauth_ensure_encryption_key") {
        if (vaultReady) return { data: false, error: null };
        vaultReady = true;
        vaultKey = TEST_ENC_KEY;
        return { data: true, error: null };
      }
      return { data: null, error: { message: "unknown_rpc" } };
    },
    from(name: string) {
      return makeBuilder(name);
    },
  };
}

const TEST_ENC_KEY = "test-oauth-encryption-key-with-at-least-64-characters-0123456789abcdef";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
test("OAuth encryption key status fails closed and never exposes key material", async () => {
  const previous = process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
  try {
    delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
    const missing = await getOAuthEncryptionKeyStatus({
      rpc: async () => ({ data: false, error: null }),
    } as any);
    assert.deepEqual(missing, {
      ready: false,
      state: "unconfigured",
      source: null,
      message: "Initialize an OAuth encryption key in the server-side secret store.",
    });
    process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = "short";
    assert.equal((await getOAuthEncryptionKeyStatus()).state, "invalid");
    process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = TEST_ENC_KEY;
    const status = await getOAuthEncryptionKeyStatus();
    assert.equal(status.ready, true);
    assert.equal(status.state, "ready");
    assert.equal(status.source, "OAUTH_TOKEN_ENCRYPTION_KEY");
    assert.equal(JSON.stringify(status).includes(TEST_ENC_KEY), false);
  } finally {
    if (previous === undefined) delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
    else process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = previous;
  }
});
test("OAuth Vault key initializes once and never returns key material", async () => {
  const previous = process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
  delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
  try {
    const db = createInMemoryOAuthDb();
    const first = await initializeOAuthEncryptionKey(USER_A, db as any);
    assert.equal(first.initialized, true);
    assert.equal(first.status.ready, true);
    assert.equal(first.status.source, "Supabase Vault");
    assert.equal(JSON.stringify(first).includes(TEST_ENC_KEY), false);
    const second = await initializeOAuthEncryptionKey(USER_A, db as any);
    assert.equal(second.initialized, false);
    assert.equal(second.status.ready, true);
    assert.equal(JSON.stringify(second).includes(TEST_ENC_KEY), false);
    assert.equal(await getOAuthEncryptionKey(db as any), TEST_ENC_KEY);
  } finally {
    if (previous === undefined) delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
    else process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = previous;
  }
});

test("confidential OAuth client creation uses hash-only storage without a decryption key", async () => {
  const previous = process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
  delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
  try {
    const db = createInMemoryOAuthDb();
    const created = await createManagedOAuthClient(
      USER_A,
      {
        name: "Confidential test client",
        description: "",
        redirectUris: ["https://client.example.com/callback"],
        allowedScopes: ["integration.connect"],
        isPublic: false,
      },
      db as any,
    );
    assert.ok(created.clientSecret);
    assert.equal(db.tables["oauth_server_clients"]![0]?.["secret_ciphertext"], null);
  } finally {
    if (previous === undefined) delete process.env["OAUTH_TOKEN_ENCRYPTION_KEY"];
    else process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = previous;
  }
});

async function withTestEnv(fn: () => Promise<void> | void) {
  const keys = [
    "OAUTH_TOKEN_ENCRYPTION_KEY",
    "OAUTH_MODRATOR_BASE_URL",
    "OAUTH_KASSEBNI_BASE_URL",
    "OAUTH_APP_MODRATOR_CLIENT_SECRET",
    "OAUTH_APP_MODRATOR_REDIRECT_URIS",
    "OAUTH_MODRATOR_CLIENT_SECRET",
  ];
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) saved[key] = process.env[key];
  process.env["OAUTH_TOKEN_ENCRYPTION_KEY"] = TEST_ENC_KEY;
  process.env["OAUTH_MODRATOR_BASE_URL"] = "https://modrator.example.com";
  process.env["OAUTH_KASSEBNI_BASE_URL"] = "https://kassebni.example.com";
  process.env["OAUTH_APP_MODRATOR_CLIENT_SECRET"] = "modrator-top-secret-value";
  process.env["OAUTH_APP_MODRATOR_REDIRECT_URIS"] = "https://modrator.example.com/oauth/callback";
  process.env["OAUTH_MODRATOR_CLIENT_SECRET"] = "dafter-at-modrator-secret";
  try {
    await fn();
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

test("PKCE S256 generates and verifies valid pairs and rejects tampered verifiers", async () => {
  const pair = await generatePkcePair();
  assert.equal(pair.codeChallengeMethod, "S256");
  assert.equal(await verifyPkceS256(pair.codeVerifier, pair.codeChallenge), true);
  assert.equal(await verifyPkceS256(`${pair.codeVerifier}x`, pair.codeChallenge), false);
  assert.equal(await verifyPkceS256("short", pair.codeChallenge), false);
});

test("AES-256-GCM encrypts and decrypts OAuth secrets and rejects tampering or wrong key", async () => {
  const secret = "dft_oat_sensitive_token_12345";
  const cipher = await encryptOAuthSecret(secret, TEST_ENC_KEY);
  assert.ok(!cipher.includes(secret));
  assert.equal(await decryptOAuthSecret(cipher, TEST_ENC_KEY), secret);
  await assert.rejects(() =>
    decryptOAuthSecret(cipher, "wrong-encryption-key-with-more-than-32-characters-999"),
  );
  await assert.rejects(() => decryptOAuthSecret(`${cipher}A`, TEST_ENC_KEY));
});

test("Basic Auth parser decodes credentials and rejects non-Basic headers", () => {
  const encoded = btoa("modrator:secret%3Avalue");
  assert.deepEqual(parseBasicAuthHeader(`Basic ${encoded}`), {
    clientId: "modrator",
    clientSecret: "secret:value",
  });
  assert.equal(parseBasicAuthHeader("Bearer abc"), null);
});

test("Approved apps registry allows Modrator and Kassebni and rejects unknown apps or redirect URIs", async () => {
  await withTestEnv(() => {
    assert.equal(findApprovedAppByServerClientId("modrator")?.appId, "modrator");
    assert.equal(findApprovedAppByServerClientId("kassebni")?.appId, "kassebni");
    assert.equal(findApprovedAppByServerClientId("unknown_app"), null);

    const modrator = getApprovedAppConfig("modrator");
    assert.equal(
      isRedirectUriAllowed(modrator, "https://modrator.example.com/oauth/callback"),
      true,
    );
    assert.equal(isRedirectUriAllowed(modrator, "https://evil.example.com/oauth/callback"), false);
    assert.equal(
      isRedirectUriAllowed(modrator, "http://modrator.example.com/oauth/callback"),
      false,
    );
    assert.equal(validateRequestedScopes(modrator, "integration.connect orders.read").ok, true);
    assert.equal(validateRequestedScopes(modrator, "admin.root").ok, false);
    const readOnlyClient = { ...modrator, allowedScopes: ["orders.read"] as const };
    assert.deepEqual(validateRequestedScopes(readOnlyClient, null), {
      ok: false,
      error: "invalid_scope",
    });
    assert.equal(
      isRedirectUriAllowed(modrator, "https://modrator.example.com:443/oauth/callback"),
      false,
    );
  });
});

test("OAuth issuer ignores untrusted production Host and Metadata uses the configured canonical origin", () => {
  const keys = [
    "NODE_ENV",
    "OAUTH_ISSUER_URL",
    "OAUTH_CLIENT_CALLBACK_BASE_URL",
    "CANONICAL_PUBLIC_BASE_URL",
    "PUBLIC_BASE_URL",
    "VERCEL",
    "VERCEL_ENV",
    "VERCEL_URL",
    "VERCEL_PROJECT_PRODUCTION_URL",
    "CF_PAGES_URL",
    "CF_PAGES_CANONICAL_URL",
    "DEPLOY_PRIME_URL",
    "URL",
  ];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    process.env["NODE_ENV"] = "production";
    const attackerRequest = new Request("https://attacker.example/path", {
      headers: { host: "attacker.example", "x-forwarded-host": "attacker.example" },
    });
    assert.equal(resolveOAuthIssuer(attackerRequest), null);
    assert.equal(getOAuthClientCallbackUrl(attackerRequest), null);

    process.env["OAUTH_ISSUER_URL"] = "https://oauth.daftar.example";
    const issuer = resolveOAuthIssuer(attackerRequest);
    assert.equal(issuer, "https://oauth.daftar.example");
    assert.equal(
      getOAuthClientCallbackUrl(attackerRequest),
      "https://oauth.daftar.example/oauth/callback",
    );
    process.env["OAUTH_ISSUER_URL"] = "https://staging.example:8443";
    assert.equal(
      getOAuthClientCallbackUrl(attackerRequest),
      "https://staging.example:8443/oauth/callback",
    );
    process.env["OAUTH_CLIENT_CALLBACK_BASE_URL"] = "https://frontend.staging.example:9443";
    assert.equal(
      getOAuthClientCallbackUrl(attackerRequest),
      "https://frontend.staging.example:9443/oauth/callback",
    );
    const metadata = getOAuthServerMetadata(issuer!);
    assert.equal(metadata.issuer, issuer);
    assert.equal(metadata.authorization_endpoint, `${issuer}/oauth/authorize`);
    assert.equal(metadata.token_endpoint, `${issuer}/api/public/oauth/token`);
    assert.deepEqual(metadata.code_challenge_methods_supported, ["S256"]);
  } finally {
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key]!;
    }
  }
});

test("Database-managed OAuth clients enforce their own redirect, scopes, secret hash and active state", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const secret = "dft_secret_dynamic_client_test_only";
    db.tables["oauth_server_clients"]!.push({
      id: "managed-client-id",
      app_id: "partner_test_001",
      name: "Partner Test",
      description: "",
      client_id: "dft_client_partner_test",
      secret_hash: await sha256Hex(secret),
      redirect_uris: ["https://partner.example.com/oauth/callback"],
      allowed_scopes: ["integration.connect", "orders.read"],
      is_active: true,
      is_public: false,
    });
    const pkce = await generatePkcePair();
    const valid = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "dft_client_partner_test",
        redirectUri: "https://partner.example.com/oauth/callback",
        scope: "integration.connect orders.read",
        state: "partner-test-state-1234",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(valid.ok, true);
    if (!valid.ok) return;

    const wrongRedirect = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "dft_client_partner_test",
        redirectUri: "https://attacker.example.com/callback",
        scope: "integration.connect",
        state: "partner-test-state-1234",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(wrongRedirect.ok, false);

    const whitespaceRedirect = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "dft_client_partner_test",
        redirectUri: " https://partner.example.com/oauth/callback ",
        scope: "integration.connect",
        state: "partner-test-state-1234",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(whitespaceRedirect.ok, false);

    const wrongScope = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "dft_client_partner_test",
        redirectUri: "https://partner.example.com/oauth/callback",
        scope: "orders.write",
        state: "partner-test-state-1234",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(wrongScope.ok, false);

    const issued = await issueAuthorizationCode({ userId: USER_A, validated: valid }, db);
    const denied = await exchangeAuthorizationCode(
      {
        clientId: "dft_client_partner_test",
        clientSecret: "wrong-secret",
        code: issued.code,
        redirectUri: "https://partner.example.com/oauth/callback",
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(denied.ok, false);

    const accepted = await exchangeAuthorizationCode(
      {
        clientId: "dft_client_partner_test",
        clientSecret: secret,
        code: issued.code,
        redirectUri: "https://partner.example.com/oauth/callback",
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(accepted.ok, true);

    db.tables["oauth_server_clients"]![0]!["is_active"] = false;
    const disabled = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "dft_client_partner_test",
        redirectUri: "https://partner.example.com/oauth/callback",
        scope: "integration.connect",
        state: "partner-test-state-1234",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(disabled.ok, false);
  });
});

test("Dafter OAuth Server enforces PKCE, prevents code replay, rotates & revokes tokens", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const pkce = await generatePkcePair();
    const redirectUri = "https://modrator.example.com/oauth/callback";

    const invalidClient = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "rogue-app",
        redirectUri,
        scope: "integration.connect",
        state: "csrf-state-12345678",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(invalidClient.ok, false);
    if (!invalidClient.ok) assert.equal(invalidClient.safeRedirectErrorUrl, null);

    const validated = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "modrator",
        redirectUri,
        scope: "integration.connect orders.read",
        state: "csrf-state-12345678",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(validated.ok, true);
    if (!validated.ok) return;

    const issued = await issueAuthorizationCode({ userId: USER_A, validated }, db);
    assert.ok(issued.redirectUrl.includes("state=csrf-state-12345678"));

    const badSecret = await exchangeAuthorizationCode(
      {
        clientId: "modrator",
        clientSecret: "wrong-secret",
        code: issued.code,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(badSecret.ok, false);

    const tokens = await exchangeAuthorizationCode(
      {
        clientId: "modrator",
        clientSecret: "modrator-top-secret-value",
        code: issued.code,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(tokens.ok, true);
    if (!tokens.ok) return;
    assert.equal(tokens.body.token_type, "Bearer");
    assert.match(tokens.body.access_token, /^dft_oat_/);
    assert.match(tokens.body.refresh_token, /^dft_ort_/);

    assert.equal((await verifyOAuthAccessToken(tokens.body.access_token, db)).active, true);
    const introspected = await introspectServerToken(
      {
        clientId: "modrator",
        clientSecret: "modrator-top-secret-value",
        token: tokens.body.access_token,
      },
      db,
    );
    assert.equal(introspected.ok && introspected.body.active, true);

    const refreshed = await refreshServerToken(
      {
        clientId: "modrator",
        clientSecret: "modrator-top-secret-value",
        refreshToken: tokens.body.refresh_token,
      },
      db,
    );
    assert.equal(refreshed.ok, true);
    if (!refreshed.ok) return;
    assert.notEqual(refreshed.body.access_token, tokens.body.access_token);
    assert.equal((await verifyOAuthAccessToken(tokens.body.access_token, db)).active, false);
    assert.equal((await verifyOAuthAccessToken(refreshed.body.access_token, db)).active, true);

    // Replaying authorization code fails and revokes tokens issued from it
    const replayCode = await exchangeAuthorizationCode(
      {
        clientId: "modrator",
        clientSecret: "modrator-top-secret-value",
        code: issued.code,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(replayCode.ok, false);
    assert.equal((await verifyOAuthAccessToken(refreshed.body.access_token, db)).active, false);
  });
});

test("Dafter OAuth Server revokes entire token family on refresh replay and supports revocation", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const pkce = await generatePkcePair();
    const redirectUri = "https://kassebni.example.com/oauth/callback";
    const validated = await validateAuthorizationRequest(
      {
        responseType: "code",
        clientId: "kassebni",
        redirectUri,
        scope: "integration.connect",
        state: "kassebni-state-99999",
        codeChallenge: pkce.codeChallenge,
        codeChallengeMethod: "S256",
      },
      db,
    );
    assert.equal(validated.ok, true);
    if (!validated.ok) return;

    const issued = await issueAuthorizationCode({ userId: USER_A, validated }, db);
    const first = await exchangeAuthorizationCode(
      {
        clientId: "kassebni",
        code: issued.code,
        redirectUri,
        codeVerifier: pkce.codeVerifier,
      },
      db,
    );
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const second = await refreshServerToken(
      { clientId: "kassebni", refreshToken: first.body.refresh_token },
      db,
    );
    assert.equal(second.ok, true);
    if (!second.ok) return;

    const reuse = await refreshServerToken(
      { clientId: "kassebni", refreshToken: first.body.refresh_token },
      db,
    );
    assert.equal(reuse.ok, false);
    assert.equal((await verifyOAuthAccessToken(second.body.access_token, db)).active, false);

    const revoked = await revokeServerToken(
      { clientId: "kassebni", token: second.body.access_token },
      db,
    );
    assert.equal(revoked.ok, true);
  });
});

test("Dafter OAuth Client handles connect, CSRF isolation, encrypted storage, refresh & disconnect", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const redirectUri = "https://dafter.example.com/oauth/callback";
    const started = await startOutboundOAuth(
      { userId: USER_A, appId: "modrator", redirectUri },
      db,
    );
    assert.equal(started.ok, true);
    if (!started.ok) return;

    const authUrl = new URL(started.authorizeUrl);
    assert.equal(authUrl.origin, "https://modrator.example.com");
    assert.equal(authUrl.searchParams.get("redirect_uri"), redirectUri);
    assert.equal(db.tables["oauth_client_states"]![0]!["redirect_uri"], redirectUri);
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    const challengeSent = authUrl.searchParams.get("code_challenge")!;

    const csrfAttempt = await completeOutboundOAuth(
      { userId: USER_B, code: "ext_code_1", state: started.state },
      { db },
    );
    assert.equal(csrfAttempt.ok, false);

    let revokedRemote = false;
    const publicTestLookup = async (_hostname: string, _options: { all: true; verbatim: true }) => [
      { address: "93.184.216.34", family: 4 },
    ];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const body = new URLSearchParams(String(init?.body ?? ""));
      if (url.endsWith("/token")) {
        const grant = body.get("grant_type");
        if (grant === "authorization_code") {
          const verifier = body.get("code_verifier") ?? "";
          assert.equal(await computePkceS256Challenge(verifier), challengeSent);
          return new Response(
            JSON.stringify({
              access_token: "partner_access_1",
              refresh_token: "partner_refresh_1",
              expires_in: 30,
              scope: "integration.connect",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (grant === "refresh_token" && body.get("refresh_token") === "partner_refresh_1") {
          return new Response(
            JSON.stringify({
              access_token: "partner_access_2",
              refresh_token: "partner_refresh_2",
              expires_in: 3600,
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
      }
      if (url.endsWith("/revoke")) {
        revokedRemote = true;
        return new Response(JSON.stringify({ revoked: true }), { status: 200 });
      }
      return new Response("not found", { status: 404 });
    };

    const completed = await completeOutboundOAuth(
      { userId: USER_A, code: "ext_code_1", state: started.state },
      { db, fetchImpl: mockFetch, lookupImpl: publicTestLookup },
    );
    assert.equal(completed.ok, true);

    const secretRow = db.tables["oauth_connection_secrets"]![0]!;
    assert.ok(!String(secretRow["access_token_ciphertext"]).includes("partner_access_1"));
    assert.ok(!String(secretRow["refresh_token_ciphertext"]).includes("partner_refresh_1"));

    const replayState = await completeOutboundOAuth(
      { userId: USER_A, code: "ext_code_1", state: started.state },
      { db, fetchImpl: mockFetch, lookupImpl: publicTestLookup },
    );
    assert.equal(replayState.ok, false);

    const listA = await listWorkspaceIntegrations(USER_A, db);
    assert.equal(listA.find((i) => i.appId === "modrator")?.status, "connected");
    assert.equal(listA.find((i) => i.appId === "kassebni")?.status, "disconnected");
    const listB = await listWorkspaceIntegrations(USER_B, db);
    assert.equal(listB.find((i) => i.appId === "modrator")?.status, "disconnected");

    const workspaceId = db.tables["workspaces"]!.find((w) => w["owner_id"] === USER_A)!["id"];
    const validToken = await getValidOutboundAccessToken(
      { workspaceId, ownerUserId: USER_A, appId: "modrator" },
      { db, fetchImpl: mockFetch, lookupImpl: publicTestLookup },
    );
    assert.deepEqual(validToken, { ok: true, accessToken: "partner_access_2" });

    const disconnected = await disconnectAppIntegration(
      { userId: USER_A, appId: "modrator" },
      { db, fetchImpl: mockFetch, lookupImpl: publicTestLookup },
    );
    assert.equal(disconnected.ok, true);
    assert.equal(revokedRemote, true);
    assert.equal(db.tables["oauth_connection_secrets"]!.length, 0);
    const listAfter = await listWorkspaceIntegrations(USER_A, db);
    assert.equal(listAfter.find((i) => i.appId === "modrator")?.status, "disconnected");
  });
});

test("manual OAuth provider settings are isolated, encrypted, retrievable and never expose its secret", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const resolver = async (_host: string, _options: { all: true; verbatim: true }) => [
      { address: "93.184.216.34", family: 4 },
    ];
    const input = {
      name: "Manual Provider",
      issuerUrl: "https://auth.example.com",
      metadataUrl: "https://auth.example.com/.well-known/oauth-authorization-server",
      authorizationUrl: "https://auth.example.com/authorize",
      tokenUrl: "https://auth.example.com/token",
      revocationUrl: "https://auth.example.com/revoke",
      clientId: "manual-client-id",
      clientSecret: "manual-client-secret-value",
      scopes: ["orders.read", "profile"],
      tokenEndpointAuthMethod: "client_secret_basic" as const,
    };
    const saved = await saveOAuthProvider(USER_A, input, db as any);
    const config = await getOAuthProviderConfig(USER_A, "workspace-a", saved.appId, db as any);
    assert.ok(config);
    assert.equal(config.outboundClientSecret, input.clientSecret);
    assert.equal(config.hasConfiguredSecret, true);
    assert.equal(config.tokenEndpointAuthMethod, "client_secret_basic");

    const integrations = await listWorkspaceIntegrations(USER_A, db as any);
    const summary = integrations.find((integration) => integration.appId === saved.appId);
    assert.ok(summary?.canConnect);
    assert.equal(JSON.stringify(summary).includes(input.clientSecret), false);
    const secretRow = db.tables["oauth_connection_secrets"]!.find(
      (row) =>
        row["connection_id"] ===
        db.tables["oauth_connections"]!.find((row) => row["app_id"] === saved.appId)!["id"],
    );
    assert.ok(secretRow);
    assert.ok(!String(secretRow["client_secret_ciphertext"]).includes(input.clientSecret));

    const edited = await saveOAuthProvider(
      USER_A,
      { ...input, appId: saved.appId, clientSecret: undefined, name: "Updated Provider" },
      db as any,
    );
    assert.equal(edited.appId, saved.appId);
    const updated = await getOAuthProviderConfig(USER_A, "workspace-a", saved.appId, db as any);
    assert.equal(updated?.name, "Updated Provider");
    assert.equal(updated?.outboundClientSecret, input.clientSecret);

    await assert.rejects(
      () =>
        assertPublicOAuthDestination("https://private.example.com/token", async () => [
          { address: "10.1.2.3", family: 4 },
        ]),
      /عناوين IP عامة فقط/,
    );
    assert.equal(
      await assertPublicOAuthDestination("https://public.example.com/token", resolver),
      "https://public.example.com/token",
    );
  });
});

test("manual OAuth provider completes authorization, refresh-token storage and disconnect while preserving configuration", async () => {
  await withTestEnv(async () => {
    const db = createInMemoryOAuthDb();
    const resolver = async () => [{ address: "93.184.216.34", family: 4 }];
    const saved = await saveOAuthProvider(
      USER_A,
      {
        name: "Lifecycle Provider",
        authorizationUrl: "https://provider.example.com/authorize",
        tokenUrl: "https://provider.example.com/token",
        revocationUrl: "https://provider.example.com/revoke",
        clientId: "lifecycle-client",
        clientSecret: "lifecycle-secret",
        scopes: ["profile"],
        tokenEndpointAuthMethod: "client_secret_basic",
      },
      db as any,
    );
    const started = await startOutboundOAuth(
      {
        userId: USER_A,
        appId: saved.appId,
        redirectUri: "https://modrator.example.com/oauth/callback",
      },
      db as any,
    );
    assert.equal(started.ok, true);
    if (!started.ok) return;
    let tokenEndpointSeen = false;
    const mockFetch: typeof fetch = async (input, init) => {
      assert.equal(String(input), "https://provider.example.com/token");
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        `Basic ${btoa("lifecycle-client:lifecycle-secret")}`,
      );
      tokenEndpointSeen = true;
      return new Response(
        JSON.stringify({
          access_token: "lifecycle-access",
          refresh_token: "lifecycle-refresh",
          expires_in: 1800,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const completed = await completeOutboundOAuth(
      { userId: USER_A, state: started.state, code: "authorization-code" },
      { db, fetchImpl: mockFetch, lookupImpl: resolver },
    );
    assert.equal(completed.ok, true);
    assert.equal(tokenEndpointSeen, true);
    const secretBefore = db.tables["oauth_connection_secrets"]!.find(
      (row) =>
        row["connection_id"] ===
        db.tables["oauth_connections"]!.find((row) => row["app_id"] === saved.appId)!["id"],
    )!;
    assert.ok(secretBefore["client_secret_ciphertext"]);
    assert.ok(!String(secretBefore["access_token_ciphertext"]).includes("lifecycle-access"));

    const disconnected = await disconnectAppIntegration(
      { userId: USER_A, appId: saved.appId },
      { db, fetchImpl: mockFetch, lookupImpl: resolver },
    );
    assert.equal(disconnected.ok, true);
    const persisted = await getOAuthProviderConfig(USER_A, "workspace-a", saved.appId, db as any);
    assert.equal(persisted?.outboundClientSecret, "lifecycle-secret");
    assert.equal(persisted?.hasConfiguredSecret, true);
    const secretAfter = db.tables["oauth_connection_secrets"]!.find(
      (row) =>
        row["connection_id"] ===
        db.tables["oauth_connections"]!.find((row) => row["app_id"] === saved.appId)!["id"],
    )!;
    assert.equal(secretAfter["access_token_ciphertext"], null);
    assert.equal(secretAfter["refresh_token_ciphertext"], null);
    assert.equal(
      await decryptOAuthSecret(secretAfter["client_secret_ciphertext"], TEST_ENC_KEY),
      "lifecycle-secret",
    );
  });
});

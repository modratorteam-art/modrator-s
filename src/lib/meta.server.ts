// Server-only Meta (Facebook) helpers: platform config, encrypted page tokens, Graph calls.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { vaultOpen, vaultSeal } from "./vault.server";
import { normalizeBaseUrl, normalizeGraphVersion } from "@/core/channels/meta";

type DB = SupabaseClient<Database>;
const TIMEOUT = 10_000;

/** Encryption key: META_TOKENS_ENC_KEY if set, else derived from the always-present server service key (no manual env setup). */
// Shared backend vault (works on any host); legacy keys only open boxes sealed before the vault existed.
const legacyKeys = () => {
  const s = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  return [process.env["META_TOKENS_ENC_KEY"] ?? "", s ? `meta-tokens:v1:${s}` : ""];
};
export const encReady = () => !!process.env["SUPABASE_SERVICE_ROLE_KEY"];
export const seal = (plain: string) => vaultSeal(plain);
/** Opens a box; `onUpgrade` persists a re-sealed copy when a legacy box was opened. */
export async function open(box: { ciphertext: string; iv: string }, onUpgrade?: (b: { ciphertext: string; iv: string }) => Promise<unknown>) {
  const { plain, upgraded } = await vaultOpen(box, legacyKeys());
  if (upgraded && onUpgrade) await onUpgrade(upgraded).catch(() => undefined);
  return plain;
}

/** Secrets entered in /admin/meta (encrypted in meta_settings). Each slot: DB value first, env fallback. */
export const SECRET_SLOTS = {
  appSecret: { col: "app_secret", env: "META_APP_SECRET" },
  verifyToken: { col: "verify_token", env: "MESSENGER_VERIFY_TOKEN" },
  waToken: { col: "wa_token", env: "WHATSAPP_ACCESS_TOKEN" },
  waVerify: { col: "wa_verify", env: "WHATSAPP_VERIFY_TOKEN" },
} as const;
export type SecretSlot = keyof typeof SECRET_SLOTS;

async function settingsRow(db: DB): Promise<any> {
  return ((await db.from("meta_settings").select("*").eq("id", 1).maybeSingle()).data as any) ?? null;
}

/** Plain secret for server use only. Never return this to the browser. */
export async function metaSecret(db: DB, slot: SecretSlot, row?: any): Promise<string | null> {
  const r = row === undefined ? await settingsRow(db) : row;
  const { col, env } = SECRET_SLOTS[slot];
  if (r?.[`${col}_ciphertext`] && r?.[`${col}_iv`] && encReady()) {
    try { return await open({ ciphertext: r[`${col}_ciphertext`], iv: r[`${col}_iv`] }, (b) => db.from("meta_settings").update({ [`${col}_ciphertext`]: b.ciphertext, [`${col}_iv`]: b.iv } as any).eq("id", 1) as any); }
    catch (e) { console.error("meta secret decrypt failed", slot, e instanceof Error ? e.message : e); }
  }
  return process.env[env] || null;
}

/** Safe status for the admin UI: source + last4 + date, never the value. */
export async function secretStatuses(db: DB) {
  const r = await settingsRow(db);
  const out: Record<SecretSlot, { set: boolean; source: "db" | "env" | null; last4: string | null; updatedAt: string | null }> = {} as any;
  for (const [slot, { col, env }] of Object.entries(SECRET_SLOTS) as [SecretSlot, (typeof SECRET_SLOTS)[SecretSlot]][]) {
    const inDb = !!r?.[`${col}_ciphertext`];
    out[slot] = inDb ? { set: true, source: "db", last4: r?.[`${col}_last4`] ?? null, updatedAt: r?.[`${col}_updated_at`] ?? null }
      : { set: !!process.env[env], source: process.env[env] ? "env" : null, last4: null, updatedAt: null };
  }
  return { row: r, secrets: out };
}

export async function saveMetaSecret(db: DB, slot: SecretSlot, value: string | null) {
  const { col } = SECRET_SLOTS[slot];
  const patch: Record<string, any> = value
    ? { ...(await (async () => { const b = await seal(value); return { [`${col}_ciphertext`]: b.ciphertext, [`${col}_iv`]: b.iv }; })()), [`${col}_last4`]: value.slice(-4), [`${col}_updated_at`]: new Date().toISOString() }
    : { [`${col}_ciphertext`]: null, [`${col}_iv`]: null, [`${col}_last4`]: null, [`${col}_updated_at`]: null };
  const r = await db.from("meta_settings").update(patch as any).eq("id", 1).select("id");
  if (r.error) throw new Error(r.error.message);
}

export async function metaConfig(db: DB) {
  const row = await settingsRow(db);
  const appSecret = await metaSecret(db, "appSecret", row);
  const verifyToken = await metaSecret(db, "verifyToken", row);
  const cfg = {
    appId: row?.app_id?.trim() || null,
    version: normalizeGraphVersion(row?.graph_version),
    baseUrl: normalizeBaseUrl(row?.public_base_url),
    appSecret,
    verifyToken,
    verifyTokenSet: !!verifyToken,
    encReady: encReady(),
    waConfigId: (row?.wa_config_id as string | null)?.trim() || null,
  };
  return { ...cfg, ready: !!(cfg.appId && cfg.baseUrl && cfg.appSecret && cfg.verifyTokenSet && cfg.encReady) };
}

export const graph = (version: string) => `https://graph.facebook.com/${version}`;

export async function graphGet(url: string, token?: string): Promise<{ ok: boolean; status: number; json: any; text: string }> {
  const r = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(TIMEOUT) });
  const text = await r.text().catch(() => "");
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, json, text };
}

export async function graphSend(method: "POST" | "DELETE", url: string, token: string, body?: unknown) {
  const r = await fetch(url, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : null, signal: AbortSignal.timeout(TIMEOUT) });
  const text = await r.text().catch(() => "");
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { ok: r.ok, status: r.status, json, text };
}

export const graphErr = (j: any, status: number) => `Meta ${status}: ${j?.error?.message ?? "خطأ غير معروف"}`;

/** Decrypted page token for a connection, or null when none is stored. */
export async function pageTokenFor(db: DB, connectionId: string): Promise<string | null> {
  const c = (await db.from("channel_credentials").select("ciphertext, iv").eq("connection_id", connectionId).maybeSingle()).data;
  if (!c) return null;
  try { return await open(c, (b) => db.from("channel_credentials").update(b as any).eq("connection_id", connectionId) as any); } catch (e) { console.error("page token decrypt failed", e instanceof Error ? e.message : e); return null; }
}

export async function pageTokenForScope(db: DB, workspaceId: string, system: Database["public"]["Enums"]["business_system"], channel: "messenger" | "whatsapp" = "messenger") {
  const conn = (await db.from("channel_connections").select("id, external_id").eq("workspace_id", workspaceId).eq("system", system).eq("channel", channel).maybeSingle()).data;
  if (!conn?.external_id) return { conn: null, token: null };
  return { conn, token: await pageTokenFor(db, conn.id) };
}

/** Verify Meta's own webhook signature (X-Hub-Signature-256, HMAC-SHA256 of the raw body with the App Secret). */
export async function verifyMetaSignature(raw: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  const got = header.slice(7);
  if (got.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

/** Platform-level audit of Meta settings changes. Details must never contain secret values (booleans/ids only). */
export async function metaAudit(db: DB, actorId: string | null, action: string, details: Record<string, unknown> = {}) {
  const r = await (db as any).from("meta_admin_audit").insert({ actor_id: actorId, action, details });
  if (r.error) console.error("meta audit failed", r.error.message);
}

/**
 * Meta privacy callback (data deletion / deauthorize) for one app-scoped Meta user id:
 * deletes stored tokens of every connection that user authorized, marks them disconnected and records the request.
 */
export async function handleMetaPrivacyRequest(db: DB, kind: "deletion" | "deauthorize", metaUserId: string) {
  const { confirmationCode } = await import("@/core/channels/meta-privacy");
  const code = confirmationCode();
  const conns = ((await (db as any).from("channel_connections").select("id, workspace_id, system, channel").eq("meta_user_id", metaUserId)).data ?? []) as { id: string; workspace_id: string; system: any; channel: string }[];
  for (const c of conns) {
    const d = await db.from("channel_credentials").delete().eq("connection_id", c.id);
    if (d.error) throw new Error(d.error.message);
    const patch: Record<string, unknown> = { status: "disconnected", webhook_subscribed: false, last_error: kind === "deletion" ? "تم حذف بيانات التفويض بطلب من Meta — أعد الربط" : "ألغى صاحب الحساب التفويض من Meta — أعد الربط", last_checked_at: new Date().toISOString() };
    if (kind === "deletion") Object.assign(patch, { external_id: null, display_name: null, granted_scopes: null, meta_user_id: null });
    const u = await db.from("channel_connections").update(patch as any).eq("id", c.id);
    if (u.error) throw new Error(u.error.message);
    await db.from("audit_logs").insert({ workspace_id: c.workspace_id, system: c.system, action: `channel.${c.channel}.meta_${kind}`, target: c.id, details: { confirmation_code: code } });
  }
  const ins = await (db as any).from("meta_data_requests").insert({ kind, confirmation_code: code, meta_user_id: metaUserId, status: "completed", connections_affected: conns.length, completed_at: new Date().toISOString() });
  if (ins.error) throw new Error(ins.error.message);
  return { code, affected: conns.length };
}

// Graph API version used on every send/typing call: platform-wide, rarely changes, so each server instance
// keeps it for 30s instead of re-reading and decrypting the whole Meta settings row per message.
import { ttlCache } from "./ttl-cache";
const graphVersionCache = ttlCache<string>(30_000);
export async function graphVersionCached(db: DB): Promise<string> {
  return graphVersionCache.get(async () => normalizeGraphVersion((await settingsRow(db))?.graph_version));
}
export const invalidateGraphVersion = () => graphVersionCache.invalidate();

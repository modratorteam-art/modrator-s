// Pure helpers for the Meta (Facebook) OAuth + Graph flow. No I/O; tested in meta.test.ts.

/** Permissions a page connection needs: list pages, subscribe the app to page webhooks, send/receive messages. */
export const REQUIRED_SCOPES = ["pages_show_list", "pages_manage_metadata", "pages_messaging"] as const;
/** Extra permissions for answering post comments (read comments + reply under them). Requested, but optional: messaging works without them. */
export const COMMENT_SCOPES = ["pages_read_engagement", "pages_manage_engagement"] as const;
/** Page task needed so the connecting user can actually message as the page. */
export const REQUIRED_PAGE_TASKS = ["MESSAGING"] as const;

export const DEFAULT_GRAPH_VERSION = "v21.0";
export const OAUTH_CALLBACK_PATH = "/api/public/meta/oauth/callback";

export function normalizeGraphVersion(v: string | null | undefined): string {
  const s = (v ?? "").trim();
  return /^v\d{1,2}\.\d$/.test(s) ? s : DEFAULT_GRAPH_VERSION;
}

/** Strip path/query; accept only http(s) origins. Returns null when invalid. */
export function normalizeBaseUrl(v: string | null | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "https:" && !(u.protocol === "http:" && u.hostname === "localhost")) return null;
    return u.origin;
  } catch { return null; }
}

export function redirectUriFor(baseUrl: string): string {
  return `${baseUrl}${OAUTH_CALLBACK_PATH}`;
}

export function buildOAuthDialogUrl(p: { appId: string; redirectUri: string; state: string; version: string }): string {
  const q = new URLSearchParams({
    client_id: p.appId, redirect_uri: p.redirectUri, state: p.state,
    response_type: "code", scope: [...REQUIRED_SCOPES, ...COMMENT_SCOPES].join(","), auth_type: "rerequest",
  });
  return `https://www.facebook.com/${normalizeGraphVersion(p.version)}/dialog/oauth?${q.toString()}`;
}

/** From Graph `/me/permissions` data → which required scopes are not granted. */
export function missingScopes(perms: { permission: string; status: string }[] | null | undefined): string[] {
  const granted = new Set((perms ?? []).filter((p) => p.status === "granted").map((p) => p.permission));
  return REQUIRED_SCOPES.filter((s) => !granted.has(s));
}

export function grantedScopes(perms: { permission: string; status: string }[] | null | undefined): string[] {
  return (perms ?? []).filter((p) => p.status === "granted").map((p) => p.permission);
}

export function missingPageTasks(tasks: string[] | null | undefined): string[] {
  const t = new Set(tasks ?? []);
  return REQUIRED_PAGE_TASKS.filter((x) => !t.has(x));
}

/** Graph error code 190 (invalid/expired token) or 102 (session) means the authorization must be renewed. */
export function isMetaAuthError(body: string | null | undefined): boolean {
  if (!body) return false;
  return /"code"\s*:\s*(190|102)\b/.test(body) || /OAuthException[\s\S]*"code"\s*:\s*(190|102)/.test(body);
}

/** Random URL-safe state (CSRF protection for the OAuth round-trip). */
export function newOAuthState(): string {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Accept the state Facebook sends back even with stray spaces or upper-case hex; null when unusable. */
export function normalizeOAuthState(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().toLowerCase();
  return /^[a-f0-9]{48}$/.test(s) ? s : null;
}

export type OAuthStateRow = { consumed_at: string | null; user_token_ciphertext: string | null; expires_at: string };
/** proceed = exchange the code; resume = Facebook hit the callback twice and the first hit already succeeded. */
export type OAuthVerdict = { kind: "proceed" } | { kind: "resume" } | { kind: "fail"; reason: "state_not_found" | "state_used" | "state_expired" };

export function judgeOAuthState(row: OAuthStateRow | null, now: number): OAuthVerdict {
  if (!row) return { kind: "fail", reason: "state_not_found" };
  if (row.consumed_at) return { kind: "fail", reason: "state_used" };
  if (new Date(row.expires_at).getTime() < now) return { kind: "fail", reason: "state_expired" };
  if (row.user_token_ciphertext) return { kind: "resume" };
  return { kind: "proceed" };
}

/** What kind of key the server holds as its "service role" key (diagnostics only — never logs the key). */
export function serverKeyKind(key: string | null | undefined): "missing" | "service" | "public" | "unknown" {
  if (!key) return "missing";
  if (key.startsWith("sb_secret_")) return "service";
  if (key.startsWith("sb_publishable_")) return "public";
  const part = key.split(".")[1];
  if (!part) return "unknown";
  try {
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return json?.role === "service_role" ? "service" : json?.role === "anon" || json?.role === "authenticated" ? "public" : "unknown";
  } catch { return "unknown"; }
}

/** Hosts that can receive Facebook callbacks/webhooks: public https sites, not local dev or login-protected previews. */
export function isCapturableBase(origin: string | null | undefined): boolean {
  const base = normalizeBaseUrl(origin);
  if (!base) return false;
  const host = new URL(base).hostname;
  if (host === "localhost" || host.endsWith(".lovableproject.com")) return false;
  if (/^id-preview--/.test(host) || /--preview--/.test(host)) return false;
  return true;
}

export const META_ERROR_LABEL: Record<string, string> = {
  access_denied: "تم إلغاء الموافقة على الصلاحيات من Facebook",
  state_invalid: "رابط الربط غير صالح أو انتهت مدته — ابدأ الربط من جديد",
  state_missing: "رجع Facebook بدون رمز الربط — ابدأ الربط من جديد من نفس المتصفح",
  state_not_found: "جلسة الربط غير موجودة — غالبًا بدأت الربط من موقع ورجعت إلى موقع آخر. ابدأ الربط من جديد من هذه الصفحة",
  state_used: "جلسة الربط هذه استُخدمت بالفعل — ابدأ الربط من جديد",
  state_expired: "انتهت مدة جلسة الربط (15 دقيقة) — ابدأ الربط من جديد",
  server_key_invalid: "مفتاح الخادم لا يسمح بقراءة جلسات الربط — أبلغ مدير المنصة (التفاصيل في مركز تحكم Meta)",
  state_lookup_failed: "تعذر على الخادم قراءة جلسة الربط — أعد المحاولة بعد قليل (التفاصيل في مركز تحكم Meta)",
  exchange_failed: "تعذر استبدال رمز التفويض مع Meta",
  not_configured: "إعدادات تطبيق Meta غير مكتملة على المنصة",
};

// ---------- Messenger webhook subscription ----------
/** Page webhook fields the app needs; "standby" delivers events while another app controls a thread. */
export const MESSENGER_SUBSCRIBED_FIELDS = ["messages", "messaging_postbacks", "standby"] as const;

/** Union of the app's current page fields (kept, order preserved) and the required ones. */
export function mergeSubscribedFields(existing: unknown): string[] {
  const out = (Array.isArray(existing) ? existing : []).map(String).filter((f) => /^[a-z_]+$/.test(f));
  for (const f of MESSENGER_SUBSCRIBED_FIELDS) if (!out.includes(f)) out.push(f);
  return [...new Set(out)];
}

/** Page comments arrive on the "feed" field; only subscribe it when the comment permissions were granted. */
export function withFeedField(fields: string[], granted: string[] | null | undefined): string[] | null {
  const g = new Set(granted ?? []);
  if (!COMMENT_SCOPES.every((s) => g.has(s))) return null;
  return fields.includes("feed") ? fields : [...fields, "feed"];
}

// ---------- Meta error classification ----------
export type MetaErrorInfo = { code: number | null; subcode: number | null; message: string | null };

/** Read code / error_subcode / message from a stored Meta error ("HTTP 400: {json}", raw JSON, or truncated text). */
export function parseMetaError(body: string | null | undefined): MetaErrorInfo | null {
  if (!body) return null;
  const at = body.indexOf("{");
  if (at >= 0) {
    try {
      const j = JSON.parse(body.slice(at));
      const e = j?.error ?? j;
      if (e && typeof e === "object" && ("code" in e || "error_subcode" in e)) {
        return { code: Number.isFinite(Number(e.code)) ? Number(e.code) : null, subcode: Number.isFinite(Number(e.error_subcode)) ? Number(e.error_subcode) : null, message: typeof e.message === "string" ? e.message : null };
      }
    } catch { /* truncated — fall through to field extraction */ }
  }
  const code = /"code"\s*:\s*(\d+)/.exec(body)?.[1];
  const sub = /"error_subcode"\s*:\s*(\d+)/.exec(body)?.[1];
  if (!code && !sub) return null;
  return { code: code ? Number(code) : null, subcode: sub ? Number(sub) : null, message: /"message"\s*:\s*"([^"]*)"/.exec(body)?.[1] ?? null };
}

export const META_HANDOVER_LOCK_SUBCODE = 2018300;

/**
 * True only for Meta's "another app is controlling this thread" send rejection (code 10, subcode 2018300).
 * Structured code/subcode wins; the text match is a fallback for bodies without readable fields.
 * Other permission errors (e.g. #27 / 1893034) are never treated as a thread ownership conflict.
 */
export function isMetaHandoverLockError(body: string | null | undefined): boolean {
  if (!body) return false;
  const info = parseMetaError(body);
  if (info?.subcode != null) return info.subcode === META_HANDOVER_LOCK_SUBCODE && (info.code == null || info.code === 10);
  return /2018300/.test(body) || /another app is controlling this thread/i.test(body);
}

/** Internal classification stored next to (never instead of) the original Meta error. */
export const MESSENGER_HANDOVER_CONFLICT = "messenger_handover_conflict";
export const HANDOVER_CONFLICT_MESSAGE = "تعارض في التحكم بالمحادثة: يوجد تطبيق آخر يتحكم حاليًا في هذه المحادثة.";

/** Only conflicts newer than this are shown as an active alert. */
export const HANDOVER_ALERT_WINDOW_MS = 7 * 24 * 3600_000;

export type HandoverConnection = { external_id: string | null; display_name: string | null; connected_at: string | null; last_outbound_at: string | null };
export type HandoverFailure = { status: string; last_error: string | null; updated_at: string };
export type HandoverStatus = { pageId: string; pageName: string | null; active: boolean; count: number; lastAt: string | null };

/**
 * Handover status of one Messenger connection. A conflict counts only when it is an unresolved delivery
 * (failed/exhausted), recent, recorded on the current page connection, and newer than the last successful send.
 */
export function handoverStatus(conn: HandoverConnection | null, failures: HandoverFailure[], now = Date.now()): HandoverStatus | null {
  if (!conn?.external_id) return null;
  const t = (v: string | null) => (v ? new Date(v).getTime() : 0);
  const after = Math.max(t(conn.connected_at), t(conn.last_outbound_at), now - HANDOVER_ALERT_WINDOW_MS);
  const hits = failures.filter((f) => (f.status === "failed" || f.status === "exhausted") && t(f.updated_at) > after && isMetaHandoverLockError(f.last_error));
  const lastAt = hits.reduce<string | null>((m, f) => (!m || t(f.updated_at) > t(m) ? f.updated_at : m), null);
  return { pageId: conn.external_id, pageName: conn.display_name || null, active: hits.length > 0, count: hits.length, lastAt };
}

/** Meta's own settings pages (general; the user picks the page by name). */
export const META_AUTOMATED_RESPONSES_URL = "https://business.facebook.com/latest/inbox/settings/automated_responses";
export const META_ADVANCED_MESSAGING_URL = "https://www.facebook.com/settings/?tab=advanced_messaging";

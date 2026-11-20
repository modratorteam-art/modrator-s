// OpenAI key validation and connection tests (pure; fetch is injected). Exactly two keys exist:
// "admin" = Admin API key for organization cost/usage monitoring, "usage" = API key that runs the models.
export type KeyKind = "admin" | "usage";
export type KeyTestStatus = "ok" | "auth_failed" | "insufficient_permissions" | "connection_error";
export interface KeyTestResult { status: KeyTestStatus; message: string }

export const KEY_LABEL: Record<KeyKind, string> = { admin: "OpenAI Admin API — مراقبة التكلفة", usage: "OpenAI Usage API — تشغيل النماذج" };
export const TEST_LABEL: Record<KeyTestStatus, string> = { ok: "نجاح", auth_failed: "فشل مصادقة", insufficient_permissions: "نقص صلاحيات", connection_error: "خطأ اتصال" };

const BASE = "https://api.openai.com/v1";

/** Shape check before saving. Admin keys are "sk-admin-…"; operating keys are other "sk-…" keys. */
export function validateKeyShape(kind: KeyKind, key: string): string | null {
  const k = key.trim();
  if (k.length < 20 || /\s/.test(k) || !k.startsWith("sk-")) return "صيغة المفتاح غير صحيحة (يجب أن يبدأ بـ sk-)";
  if (kind === "admin" && !k.startsWith("sk-admin-")) return "مفتاح المراقبة يجب أن يكون Admin API key يبدأ بـ sk-admin-";
  if (kind === "usage" && k.startsWith("sk-admin-")) return "مفتاح Admin لا يصلح لتشغيل النماذج؛ استخدم مفتاح API عادي";
  return null;
}

export function classifyResponse(status: number, body: string): KeyTestResult {
  if (status >= 200 && status < 300) return { status: "ok", message: "الاتصال ناجح" };
  const msg = (() => { try { return String(JSON.parse(body)?.error?.message ?? ""); } catch { return ""; } })().slice(0, 200);
  if (status === 401) return { status: "auth_failed", message: msg || "المفتاح غير صالح أو ملغى" };
  if (status === 403) return { status: "insufficient_permissions", message: msg || "المفتاح لا يملك الصلاحيات المطلوبة" };
  return { status: "connection_error", message: `HTTP ${status}${msg ? `: ${msg}` : ""}` };
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/** Tests each key against the exact endpoints it will be used for. */
export async function testKey(kind: KeyKind, key: string, fetcher: Fetch = fetch, now = Date.now()): Promise<KeyTestResult> {
  const headers = { Authorization: `Bearer ${key}` };
  const start = Math.floor(now / 1000) - 86400;
  const urls = kind === "admin"
    ? [`${BASE}/organization/costs?start_time=${start}&limit=1`, `${BASE}/organization/usage/completions?start_time=${start}&limit=1`]
    : [`${BASE}/models`];
  for (const url of urls) {
    let res: Response;
    try { res = await fetcher(url, { headers }); } catch (e) {
      return { status: "connection_error", message: (e instanceof Error ? e.message : String(e)).slice(0, 200) };
    }
    const r = classifyResponse(res.status, res.ok ? "" : await res.text().catch(() => ""));
    if (r.status !== "ok") return r;
  }
  return { status: "ok", message: kind === "admin" ? "واجهتا التكلفة والاستخدام متاحتان" : "مفتاح التشغيل يعمل" };
}

/** Transcription models must report token usage so they can be billed by the existing token accounting. */
export function transcribeModelBillable(model: string): boolean {
  return /transcribe/i.test(model) && !/^whisper/i.test(model);
}

export const last4 = (k: string) => k.trim().slice(-4);

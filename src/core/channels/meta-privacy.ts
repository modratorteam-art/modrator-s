// Pure helpers for Meta privacy callbacks (data deletion / deauthorize) and WhatsApp integration status.
// No I/O: safe to unit-test and to import from server routes.

const b64urlToBytes = (s: string): Uint8Array => {
  const pad = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export type SignedRequest = { user_id: string; algorithm: string; issued_at?: number };

/**
 * Verify and decode Meta's `signed_request` (base64url(sig).base64url(payload), HMAC-SHA256 with the App Secret).
 * Returns null on any malformed input, wrong algorithm or bad signature.
 */
export async function parseSignedRequest(signed: string | null | undefined, appSecret: string): Promise<SignedRequest | null> {
  if (!signed || !appSecret) return null;
  const parts = signed.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  let payload: any;
  let sig: Uint8Array;
  try {
    sig = b64urlToBytes(parts[0]);
    payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  } catch { return null; }
  if (String(payload?.algorithm ?? "").toUpperCase() !== "HMAC-SHA256") return null;
  if (!payload?.user_id || typeof payload.user_id !== "string" && typeof payload.user_id !== "number") return null;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(parts[1])));
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i]! ^ sig[i]!;
  if (diff !== 0) return null;
  return { user_id: String(payload.user_id), algorithm: "HMAC-SHA256", issued_at: payload.issued_at };
}

/** Random, non-guessable confirmation code returned to Meta. */
export function confirmationCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return "MD-" + [...b].map((x) => x.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export type WaIntegrationState = "incomplete" | "needs_external" | "under_review" | "ready_to_test" | "working";

export const WA_STATE_LABEL: Record<WaIntegrationState, string> = {
  incomplete: "غير مكتمل",
  needs_external: "يحتاج إعدادًا خارجيًا",
  under_review: "قيد المراجعة",
  ready_to_test: "جاهز للاختبار",
  working: "يعمل",
};

export type WaStatusInput = {
  appId: boolean; appSecret: boolean; verifyToken: boolean; configId: boolean; baseUrl: boolean; encReady: boolean;
  /** Result of the last self-test against the stable webhook URL (null = never run). */
  selfTestOk: boolean | null;
  /** A real Meta-signed WhatsApp event was received recently (not our self-test). */
  recentRealEvent: boolean;
  activeConnections: number;
};

/**
 * Honest integration status:
 * - incomplete: required platform settings missing.
 * - needs_external: settings saved but the stable webhook URL fails the self-test (not deployed / wrong URL / wrong secret).
 * - under_review: settings + webhook OK, but no number has connected yet (waiting on Meta setup / App Review / first signup).
 * - ready_to_test: at least one number connected, but no real Meta event received recently.
 * - working: a connected number and real Meta events arriving.
 */
export function waIntegrationStatus(i: WaStatusInput): { state: WaIntegrationState; missing: string[]; reason: string } {
  const missing = [
    !i.appId && "App ID", !i.appSecret && "App Secret", !i.verifyToken && "Verify Token للويب هوك",
    !i.configId && "Configuration ID", !i.baseUrl && "عنوان الخادم الثابت", !i.encReady && "مفتاح التشفير على الخادم",
  ].filter(Boolean) as string[];
  if (missing.length) return { state: "incomplete", missing, reason: `ناقص: ${missing.join("، ")}` };
  if (i.selfTestOk !== true)
    return { state: "needs_external", missing, reason: i.selfTestOk === null ? "لم يُجرَ اختبار استقبال Webhook بعد" : "اختبار استقبال Webhook فشل — تحقق من النشر والعنوان الثابت" };
  if (i.activeConnections === 0)
    return { state: "under_review", missing, reason: "الإعدادات والويب هوك سليمة؛ لم يُربط أي رقم بعد (بانتظار إعداد Meta / App Review / أول ربط)" };
  if (!i.recentRealEvent)
    return { state: "ready_to_test", missing, reason: "يوجد رقم مربوط لكن لم تصل أحداث حقيقية من Meta خلال 7 أيام — أرسل رسالة تجريبية" };
  return { state: "working", missing, reason: "أحداث Meta الحقيقية تصل والأرقام مربوطة" };
}

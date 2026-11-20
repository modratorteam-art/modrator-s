// Server-only access to the two encrypted OpenAI keys (table openai_credentials: service role only).
// Plain keys exist only in memory inside server handlers; they are never returned to the browser or logged.
import { vaultOpen, vaultSeal } from "./vault.server";
import { last4, testKey, type KeyKind, type KeyTestResult } from "@/core/billing/openai-keys";

async function db() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
/** Legacy keys (pre-vault boxes only). New boxes use the shared backend vault, readable from any host. */
const legacyKeys = () => {
  const s = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  return [process.env["OPENAI_KEYS_ENC_KEY"] ?? "", s ? `openai-keys:v1:${s}` : ""];
};
/** Encryption is always available once the server can reach the backend. */
export const encKey = () => (process.env["SUPABASE_SERVICE_ROLE_KEY"] ? "vault" : "");

async function decryptRow(kind: KeyKind, box: { ciphertext: string; iv: string }): Promise<string> {
  const { plain, upgraded } = await vaultOpen(box, legacyKeys());
  if (upgraded) await (await db()).from("openai_credentials").update(upgraded).eq("kind", kind);
  return plain;
}

/** Decrypted key, or null when missing/disabled. */
export async function getOpenAiKey(kind: KeyKind): Promise<string | null> {
  if (!encKey()) return null;
  const r = await (await db()).from("openai_credentials").select("ciphertext, iv, enabled").eq("kind", kind).maybeSingle();
  if (r.error || !r.data || !r.data.enabled) return null;
  try { return await decryptRow(kind, r.data); } catch { console.error("openai key decrypt failed", kind); return null; }
}

export async function saveOpenAiKey(kind: KeyKind, key: string, userId: string) {
  const box = await vaultSeal(key.trim());
  const r = await (await db()).from("openai_credentials").upsert({
    kind, ...box, last4: last4(key), enabled: true, updated_at: new Date().toISOString(), updated_by: userId,
    last_test_at: null, last_test_status: null, last_test_message: null,
  });
  if (r.error) throw new Error(r.error.message);
}

export async function setOpenAiKeyEnabled(kind: KeyKind, enabled: boolean) {
  const r = await (await db()).from("openai_credentials").update({ enabled }).eq("kind", kind).select("kind");
  if (r.error) throw new Error(r.error.message);
  if (!r.data?.length) throw new Error("لا يوجد مفتاح محفوظ");
}

export async function runKeyTest(kind: KeyKind): Promise<KeyTestResult> {
  const d = await db();
  const row = await d.from("openai_credentials").select("ciphertext, iv").eq("kind", kind).maybeSingle();
  if (!row.data) return { status: "auth_failed", message: "لا يوجد مفتاح محفوظ" };
  let key: string;
  try { key = await decryptRow(kind, row.data); } catch { return { status: "auth_failed", message: "تعذر فك تشفير المفتاح المحفوظ — أعد إدخاله" }; }
  const res = await testKey(kind, key);
  await d.from("openai_credentials").update({ last_test_at: new Date().toISOString(), last_test_status: res.status, last_test_message: res.message }).eq("kind", kind);
  return res;
}

/** Safe metadata for the admin UI (no key material). */
export async function keyStatuses() {
  const r = await (await db()).from("openai_credentials").select("kind, last4, enabled, updated_at, last_test_at, last_test_status, last_test_message");
  if (r.error) throw new Error(r.error.message);
  return r.data ?? [];
}

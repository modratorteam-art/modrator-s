// Server-only AES-GCM vault. Rotations commit all snapshots atomically; the encrypted
// retired-key ring also recovers boxes written by requests already in flight.
import { openSecret, sealSecret } from "@/core/billing/secret-box";
import { z } from "zod";

const V2 = "v2:";
async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

export async function masterKey(): Promise<string> {
  const fallback = process.env["PLATFORM_MASTER_KEY"]?.trim();
  if (fallback && fallback.length < 32) throw new Error("مرجع مفتاح الخزانة غير صالح");
  let db;
  try { db = await admin(); } catch {
    if (fallback) return fallback;
    throw new Error("تعذر تجهيز مفتاح الخزانة");
  }
  const current = await db.from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
  if (!current.error && typeof current.data?.master_key === "string" && current.data.master_key.length >= 32)
    return current.data.master_key;
  if (current.error && fallback) return fallback;
  if (current.error) throw new Error("تعذر قراءة مفتاح الخزانة");
  if (!fallback) throw new Error("مفتاح الخزانة غير موجود؛ لن يتم إنشاء مفتاح بديل عشوائي");
  // Ignore a competing initializer rather than overwriting its key.
  const saved = await db.from("platform_vault").upsert({ id: 1, master_key: fallback }, { onConflict: "id", ignoreDuplicates: true });
  if (saved.error) return fallback;
  const again = await db.from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
  return typeof again.data?.master_key === "string" ? again.data.master_key : fallback;
}

type Box = { ciphertext: string; iv: string };
async function sealWith(plain: string, key: string): Promise<Box> {
  const box = await sealSecret(plain, key);
  return { ciphertext: V2 + box.ciphertext, iv: box.iv };
}
export async function vaultSeal(plain: string): Promise<Box> {
  return sealWith(plain, await masterKey());
}

async function retiredKeys(key: string): Promise<string[]> {
  const { data, error } = await (await admin()).from("platform_vault")
    .select("retired_keys_ciphertext,retired_keys_iv,previous_master_key").eq("id", 1).maybeSingle();
  if (error) throw new Error("تعذر قراءة سجل مفاتيح الخزانة");
  let keys: string[] = [];
  if (data?.retired_keys_ciphertext && data.retired_keys_iv) {
    const plain = await openSecret({ ciphertext: data.retired_keys_ciphertext, iv: data.retired_keys_iv }, key);
    keys = z.array(z.string().min(32)).parse(JSON.parse(plain));
  }
  if (data?.previous_master_key) keys.push(data.previous_master_key);
  return [...new Set(keys)];
}

export async function vaultOpen(box: Box, legacy: string[]): Promise<{ plain: string; upgraded: Box | null }> {
  const current = await masterKey();
  if (box.ciphertext.startsWith(V2)) {
    const raw = { ciphertext: box.ciphertext.slice(V2.length), iv: box.iv };
    try { return { plain: await openSecret(raw, current), upgraded: null }; } catch {
      // A completed rotation can race this read: refresh before opening its ring.
      const latest = await masterKey();
      for (const key of [...new Set([latest, ...await retiredKeys(latest)])]) {
        try { return { plain: await openSecret(raw, key), upgraded: await sealWith(await openSecret(raw, key), latest) }; } catch { /* try next retained key */ }
      }
      throw new Error("تعذر فتح صندوق الخزانة");
    }
  }
  for (const key of legacy.filter((value) => value.length >= 32)) {
    try { return { plain: await openSecret(box, key), upgraded: await sealWith(await openSecret(box, key), current) }; } catch { /* legacy candidate */ }
  }
  throw new Error("لا يوجد مفتاح قديم صالح لفتح الصندوق");
}

// Explicit allowlist mirrors the privileged SQL function; never accepts a caller's table names.
const targets = [
  ["platform_vault", "id", "dafter_webhook_secret_ciphertext", "dafter_webhook_secret_iv"],
  ["oauth_connections", "id", "access_token_ciphertext", "access_token_iv"],
  ["oauth_connections", "id", "refresh_token_ciphertext", "refresh_token_iv"],
  ["channel_credentials", "id", "ciphertext", "iv"],
  ["openai_credentials", "id", "ciphertext", "iv"],
  ["meta_settings", "id", "app_secret_ciphertext", "app_secret_iv"],
  ["meta_settings", "id", "verify_token_ciphertext", "verify_token_iv"],
  ["meta_settings", "id", "wa_token_ciphertext", "wa_token_iv"],
  ["meta_settings", "id", "wa_verify_ciphertext", "wa_verify_iv"],
  ["meta_pixel_settings", "workspace_id", "token_ciphertext", "token_iv"],
  ["meta_oauth_states", "state", "user_token_ciphertext", "user_token_iv"],
  ["oauth_client_states", "id", "code_verifier_ciphertext", "code_verifier_iv"],
] as const;

/** Internal service-only utility. Does not expose keys or plaintext in its result. */
export async function vaultRotateMasterKey(newKey: string): Promise<{ rotated: number }> {
  if (newKey.length < 32) throw new Error("مفتاح الخزانة الجديد غير صالح");
  const current = await masterKey();
  if (newKey === current) throw new Error("يجب استخدام مفتاح جديد");
  const keys = [...new Set([current, ...await retiredKeys(current)])];
  // Dynamic projections are restricted above, outside generated query inference.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db: any = await admin();
  const patches: Array<Record<string, string>> = [];
  for (const [table, idColumn, ciphertextColumn, ivColumn] of targets) {
    for (let offset = 0; ; offset += 200) {
      const result = await db.from(table).select(`${idColumn},${ciphertextColumn},${ivColumn}`)
        .order(idColumn).range(offset, offset + 199);
      if (result.error) throw new Error("تعذر تجهيز تدوير الخزانة");
      const rows = (result.data ?? []) as Array<Record<string, unknown>>;
      for (const row of rows) {
        const ciphertext = row[ciphertextColumn], iv = row[ivColumn], id = row[idColumn];
        if (typeof ciphertext !== "string" || !ciphertext.startsWith(V2)) continue;
        if (typeof iv !== "string" || id == null) throw new Error("صندوق الخزانة غير مكتمل");
        let plain: string | undefined;
        for (const key of keys) {
          try { plain = await openSecret({ ciphertext: ciphertext.slice(V2.length), iv }, key); break; } catch { /* retained key */ }
        }
        if (plain === undefined) throw new Error("تعذر تجهيز تدوير الخزانة");
        const sealed = await sealWith(plain, newKey);
        patches.push({ table, idColumn, ciphertextColumn, ivColumn, id: String(id), oldCiphertext: ciphertext, oldIv: iv, ...sealed });
      }
      if (rows.length < 200) break;
    }
  }
  const ring = await sealSecret(JSON.stringify(keys), newKey);
  const { data, error } = await db.rpc("rotate_platform_vault", {
    p_expected_key: current, p_new_key: newKey,
    p_retired_ciphertext: ring.ciphertext, p_retired_iv: ring.iv, p_patches: patches,
  });
  if (error || typeof data !== "number") throw new Error("تعذر إتمام تدوير الخزانة؛ لم تُعتمد التغييرات");
  return { rotated: data };
}

// Server-only shared encryption for every secret entered through the UI (OpenAI keys, Meta secrets, page tokens).
// The master key lives in `platform_vault` (service-role only), so ANY host (Lovable, Vercel, Hostinger…) connected
// to the same backend can decrypt — no per-host env setup. Boxes sealed with it are tagged "v2:".
// Older boxes (sealed with an env/derived key) are still opened via legacy keys and re-sealed on read.
import { openSecret, sealSecret } from "@/core/billing/secret-box";

const V2 = "v2:";
let cached: string | null = null;

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }

export async function masterKey(): Promise<string> {
  if (cached) return cached;
  const db = await admin();
  const r = await (db as any).from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
  if (r.data?.master_key) return (cached = r.data.master_key as string);
  const fresh = [...crypto.getRandomValues(new Uint8Array(48))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await (db as any).from("platform_vault").insert({ id: 1, master_key: fresh });
  const again = await (db as any).from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
  if (!again.data?.master_key) throw new Error("تعذر تجهيز مفتاح التشفير");
  return (cached = again.data.master_key as string);
}

export async function vaultSeal(plain: string): Promise<{ ciphertext: string; iv: string }> {
  const b = await sealSecret(plain, await masterKey());
  return { ciphertext: V2 + b.ciphertext, iv: b.iv };
}

/** Opens a box; `legacy` = keys older boxes may have been sealed with. `upgraded` is set when a legacy box was opened. */
export async function vaultOpen(box: { ciphertext: string; iv: string }, legacy: string[]): Promise<{ plain: string; upgraded: { ciphertext: string; iv: string } | null }> {
  if (box.ciphertext.startsWith(V2)) {
    return { plain: await openSecret({ ciphertext: box.ciphertext.slice(V2.length), iv: box.iv }, await masterKey()), upgraded: null };
  }
  let last: unknown = new Error("لا يوجد مفتاح قديم متاح");
  for (const k of legacy.filter((x) => x && x.length >= 32)) {
    try {
      const plain = await openSecret(box, k);
      return { plain, upgraded: await vaultSeal(plain) };
    } catch (e) { last = e; }
  }
  throw last;
}

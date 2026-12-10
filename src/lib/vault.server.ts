// Server-only shared encryption for every secret entered through the UI (OpenAI keys, Meta secrets, page tokens).
// The master key lives in `platform_vault` (service-role only), so ANY host (Lovable, Vercel, Hostinger…) connected
// to the same backend can decrypt — no per-host env setup. Boxes sealed with it are tagged "v2:".
// Older boxes (sealed with an env/derived key) are still opened via legacy keys and re-sealed on read.
import { openSecret, sealSecret } from "@/core/billing/secret-box";

const V2 = "v2:";
let cached: string | null = null;

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

export async function masterKey(): Promise<string> {
  if (cached) return cached;
  const fallback = process.env["PLATFORM_MASTER_KEY"]?.trim();
  if (fallback && fallback.length < 32) throw new Error("مرجع مفتاح الخزانة غير صالح");

  // Dafter vault rows are outside the generated Supabase Database type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let db: any;
  try {
    db = await admin();
    const current = await db.from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
    if (
      !current.error &&
      typeof current.data?.master_key === "string" &&
      current.data.master_key.length >= 32
    ) {
      return (cached = current.data.master_key);
    }
    if (current.error && fallback) return (cached = fallback);
    if (current.error) throw new Error("تعذر قراءة مفتاح الخزانة");
    if (!fallback) throw new Error("مفتاح الخزانة غير موجود؛ لن يتم إنشاء مفتاح بديل عشوائي");

    const saved = await db
      .from("platform_vault")
      .upsert({ id: 1, master_key: fallback }, { onConflict: "id" });
    if (saved.error) {
      const again = await db.from("platform_vault").select("master_key").eq("id", 1).maybeSingle();
      if (typeof again.data?.master_key === "string" && again.data.master_key.length >= 32) {
        return (cached = again.data.master_key);
      }
      return (cached = fallback);
    }
    return (cached = fallback);
  } catch (error) {
    if (fallback && !db) return (cached = fallback);
    throw error instanceof Error ? error : new Error("تعذر تجهيز مفتاح الخزانة");
  }
}

export async function vaultSeal(plain: string): Promise<{ ciphertext: string; iv: string }> {
  const b = await sealSecret(plain, await masterKey());
  return { ciphertext: V2 + b.ciphertext, iv: b.iv };
}

/** Opens a box; `legacy` = keys older boxes may have been sealed with. `upgraded` is set when a legacy box was opened. */
export async function vaultOpen(
  box: { ciphertext: string; iv: string },
  legacy: string[],
): Promise<{ plain: string; upgraded: { ciphertext: string; iv: string } | null }> {
  if (box.ciphertext.startsWith(V2)) {
    return {
      plain: await openSecret(
        { ciphertext: box.ciphertext.slice(V2.length), iv: box.iv },
        await masterKey(),
      ),
      upgraded: null,
    };
  }
  let last: unknown = new Error("لا يوجد مفتاح قديم متاح");
  for (const k of legacy.filter((x) => x && x.length >= 32)) {
    try {
      const plain = await openSecret(box, k);
      return { plain, upgraded: await vaultSeal(plain) };
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

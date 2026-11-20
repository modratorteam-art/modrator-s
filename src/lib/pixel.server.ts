// Sends queued order events (meta_pixel_events, filled by a DB trigger on orders) to each store's own Meta pixel
// via the Conversions API. Server-only; the store's token is sealed with vault.server.ts and never leaves the server.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { buildPixelEvent, type PixelKind } from "@/core/pixel/events";
import { vaultOpen } from "./vault.server";
import { graphVersionCached } from "./meta.server";

type DB = SupabaseClient<Database>;
const MAX_ATTEMPTS = 5;

export async function pixelToken(row: { token_ciphertext: string | null; token_iv: string | null }): Promise<string | null> {
  if (!row.token_ciphertext || !row.token_iv) return null;
  return (await vaultOpen({ ciphertext: row.token_ciphertext, iv: row.token_iv }, [])).plain;
}

/** POST events to `/{pixel}/events`; returns null on success, else Meta's error text. */
export async function postPixel(db: DB, pixelId: string, token: string, data: unknown[], testCode: string | null): Promise<string | null> {
  const v = await graphVersionCached(db);
  const res = await fetch(`https://graph.facebook.com/${v}/${pixelId}/events?access_token=${encodeURIComponent(token)}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
    body: JSON.stringify({ data, partner_agent: "lovable", ...(testCode ? { test_event_code: testCode } : {}) }),
  });
  if (res.ok) return null;
  const body = await res.text();
  let msg = body;
  try { msg = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? body; } catch { /* keep raw */ }
  return `[${res.status}] ${msg}`.slice(0, 500);
}

/** Checks a pixel id + token pair with Meta before saving (no event is sent). */
export async function verifyPixel(db: DB, pixelId: string, token: string): Promise<string | null> {
  const v = await graphVersionCached(db);
  const res = await fetch(`https://graph.facebook.com/${v}/${pixelId}?fields=id,name&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(10_000) });
  if (res.ok) return null;
  const t = await res.text();
  try { return (JSON.parse(t) as { error?: { message?: string } }).error?.message ?? t; } catch { return t.slice(0, 300); }
}

/** Sends pending events (optionally for one workspace). Duplicates are harmless: Meta dedups on event_id. */
export async function dispatchPixelEvents(db: DB, opts: { workspaceId?: string; limit?: number } = {}) {
  let q = db.from("meta_pixel_events").select("id, workspace_id, order_id, kind, event_id, attempts, occurred_at")
    .eq("status", "pending").order("created_at", { ascending: true }).limit(opts.limit ?? 50);
  if (opts.workspaceId) q = q.eq("workspace_id", opts.workspaceId);
  const { data: events, error } = await q;
  if (error) throw new Error(error.message);
  const out = { sent: 0, failed: 0, skipped: 0 };
  const settingsCache = new Map<string, { pixel_id: string | null; token: string | null; test: string | null; enabled: boolean }>();

  for (const ev of events ?? []) {
    const mark = async (patch: Database["public"]["Tables"]["meta_pixel_events"]["Update"]) => {
      const r = await db.from("meta_pixel_events").update(patch).eq("id", ev.id);
      if (r.error) console.error("pixel event update failed", r.error.message);
    };
    try {
      let st = settingsCache.get(ev.workspace_id);
      if (!st) {
        const row = (await db.from("meta_pixel_settings").select("pixel_id, token_ciphertext, token_iv, test_event_code, enabled").eq("workspace_id", ev.workspace_id).maybeSingle()).data;
        st = { pixel_id: row?.pixel_id ?? null, token: row ? await pixelToken(row) : null, test: row?.test_event_code ?? null, enabled: !!row?.enabled };
        settingsCache.set(ev.workspace_id, st);
      }
      if (!st.enabled || !st.pixel_id || !st.token) { await mark({ status: "skipped", last_error: "الربط غير مفعّل" }); out.skipped++; continue; }

      const o = (await db.from("orders").select("id, reference, total, currency, recipient_name, phone, shipping_city, customer_id, conversation_id, order_items(item_id, quantity)").eq("id", ev.order_id).maybeSingle()).data;
      if (!o) { await mark({ status: "skipped", last_error: "الطلب غير موجود" }); out.skipped++; continue; }
      let channel: "messenger" | "whatsapp" | "other" | null = null, pageId: string | null = null, psid: string | null = null;
      if (o.conversation_id) {
        channel = (await db.from("conversations").select("channel").eq("id", o.conversation_id).maybeSingle()).data?.channel ?? null;
        if (channel === "messenger" && o.customer_id) {
          pageId = (await db.from("channel_connections").select("external_id").eq("workspace_id", ev.workspace_id).eq("channel", "messenger").limit(1)).data?.[0]?.external_id ?? null;
          psid = (await db.from("customer_channels").select("handle").eq("customer_id", o.customer_id).eq("channel", "messenger").limit(1)).data?.[0]?.handle ?? null;
        }
      }
      const event = await buildPixelEvent(
        { ...o, total: o.total == null ? null : Number(o.total), items: (o.order_items ?? []).map((i) => ({ item_id: i.item_id, quantity: i.quantity })) },
        { kind: ev.kind as PixelKind, eventId: ev.event_id, occurredAt: ev.occurred_at, channel, pageId, psid },
      );
      if (!event) { await mark({ status: "skipped", last_error: "أقدم من 7 أيام — ميتا لا تقبله" }); out.skipped++; continue; }
      const err = await postPixel(db, st.pixel_id, st.token, [event], st.test);
      if (!err) { await mark({ status: "sent", sent_at: new Date().toISOString(), last_error: null, attempts: ev.attempts + 1 }); out.sent++; }
      else { await mark({ status: ev.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending", attempts: ev.attempts + 1, last_error: err }); out.failed++; }
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      await mark({ status: ev.attempts + 1 >= MAX_ATTEMPTS ? "failed" : "pending", attempts: ev.attempts + 1, last_error: msg });
      out.failed++;
    }
  }
  return out;
}

// Customer identity on inbound messages (server-only, admin client). Never throws: a failed name lookup
// must not stop the message from being stored or answered.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { InboundMessage } from "@/core/channels";
import { healMessenger, healWhatsApp, isPlaceholderName, newCustomerIdentity, type CustomerIdentity } from "@/core/channels/identity";

type DB = SupabaseClient<Database>;
type Scope = { workspace_id: string; system: Database["public"]["Enums"]["business_system"] };
export const MESSENGER_NAME_TIMEOUT_MS = 3500;

/** Real Messenger name from Meta (GET /{PSID}?fields=name with the page token), capped at 3.5 s. Null on any failure. */
export async function fetchMessengerName(db: DB, scope: Scope, psid: string): Promise<string | null> {
  try {
    if (!/^\d{5,30}$/.test(psid)) return null;
    const { pageTokenForScope, graphVersionCached } = await import("./meta.server");
    const { token } = await pageTokenForScope(db, scope.workspace_id, scope.system);
    if (!token) return null;
    const v = await graphVersionCached(db);
    const r = await fetch(`https://graph.facebook.com/${v}/${psid}?fields=name`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(MESSENGER_NAME_TIMEOUT_MS) });
    if (!r.ok) return null;
    const j = (await r.json().catch(() => null)) as { name?: unknown } | null;
    return typeof j?.name === "string" && j.name.trim() ? j.name.trim() : null;
  } catch {
    return null;
  }
}

/** Name + phone for a customer seen for the first time on this channel. */
export async function identityForNewCustomer(db: DB, scope: Scope, m: InboundMessage): Promise<CustomerIdentity> {
  const fetched = m.channel === "messenger" ? await fetchMessengerName(db, scope, m.senderId) : null;
  return newCustomerIdentity(m.channel, m.senderId, m.senderName, fetched);
}

/** Auto-heal an existing customer's name/phone. Best effort: logs and returns on any error. */
export async function healCustomerIdentity(db: DB, scope: Scope, customerId: string, m: InboundMessage): Promise<void> {
  try {
    const c = (await db.from("customers").select("name, phone").eq("id", customerId).eq("workspace_id", scope.workspace_id).maybeSingle()).data;
    if (!c) return;
    let patch: Partial<CustomerIdentity> | null = null;
    if (m.channel === "whatsapp") patch = healWhatsApp(c, m.senderId, m.senderName);
    else if (isPlaceholderName(c.name)) {
      const name = healMessenger(c.name, await fetchMessengerName(db, scope, m.senderId));
      patch = name ? { name } : null;
    }
    if (!patch) return;
    const r = await db.from("customers").update(patch).eq("id", customerId).eq("workspace_id", scope.workspace_id);
    if (r.error) console.error("customer identity heal failed", r.error.message);
  } catch (e) {
    console.error("customer identity heal failed", e instanceof Error ? e.message : e);
  }
}

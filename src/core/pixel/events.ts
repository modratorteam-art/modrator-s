// Pure rules for sending order outcomes to a store's Meta pixel through the Conversions API (tested in events.test.ts).
// Orders come from Messenger/WhatsApp chats, so events are chat events, never website events.

export type PixelKind = "placed" | "delivered" | "returned";

/** Placed = standard Purchase (what ads optimise on); delivered/returned are extra custom events. */
export const PIXEL_EVENT_NAME: Record<PixelKind, string> = { placed: "Purchase", delivered: "OrderDelivered", returned: "OrderReturned" };

/** Meta rejects events older than 7 days. */
export const MAX_EVENT_AGE_S = 7 * 24 * 3600;

export async function sha256(v: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const DIGITS: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };

/** Egyptian phone → digits with country code (01xxxxxxxxx → 201xxxxxxxxx), as Meta expects before hashing. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/[٠-٩]/g, (c) => DIGITS[c] ?? c).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^01\d{9}$/.test(d)) d = `2${d}`;
  else if (/^1\d{9}$/.test(d)) d = `20${d}`;
  return d.length >= 8 && d.length <= 15 ? d : null;
}

const clean = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export interface PixelOrder {
  id: string; reference: string | null; total: number | null; currency: string;
  recipient_name: string | null; phone: string | null; shipping_city: string | null; customer_id: string | null;
  items: { item_id: string | null; quantity: number }[];
}
export interface PixelContext {
  kind: PixelKind; eventId: string; occurredAt: string;
  channel: "messenger" | "whatsapp" | "other" | null;
  /** Messenger only: the business Page id and the customer's page-scoped id. */
  pageId?: string | null; psid?: string | null;
}

/** Builds one Conversions API event; returns null when it is too old to send. */
export async function buildPixelEvent(o: PixelOrder, c: PixelContext, now: Date = new Date()): Promise<Record<string, unknown> | null> {
  const eventTime = Math.floor(new Date(c.occurredAt).getTime() / 1000);
  if (Math.floor(now.getTime() / 1000) - eventTime > MAX_EVENT_AGE_S) return null;

  const user: Record<string, unknown> = { country: [await sha256("eg")] };
  const ph = normalizePhone(o.phone);
  if (ph) user["ph"] = [await sha256(ph)];
  const parts = o.recipient_name ? clean(o.recipient_name).split(" ") : [];
  if (parts[0]) user["fn"] = [await sha256(parts[0])];
  if (parts.length > 1) user["ln"] = [await sha256(parts[parts.length - 1]!)];
  if (o.shipping_city) user["ct"] = [await sha256(clean(o.shipping_city).replace(/\s/g, ""))];
  if (o.customer_id) user["external_id"] = [await sha256(o.customer_id)];

  const messenger = c.channel === "messenger" && !!c.pageId && !!c.psid;
  if (messenger) { user["page_id"] = c.pageId; user["page_scoped_user_id"] = c.psid; }

  const ids = o.items.map((i) => i.item_id).filter((x): x is string => !!x);
  const custom: Record<string, unknown> = {
    currency: o.currency || "EGP", value: Number(o.total ?? 0), order_id: o.reference ?? o.id,
    num_items: o.items.reduce((s, i) => s + i.quantity, 0),
  };
  if (ids.length) {
    custom["content_type"] = "product";
    custom["content_ids"] = ids;
    custom["contents"] = o.items.filter((i) => i.item_id).map((i) => ({ id: i.item_id, quantity: i.quantity }));
  }

  return {
    event_name: PIXEL_EVENT_NAME[c.kind], event_time: eventTime, event_id: c.eventId,
    action_source: messenger ? "business_messaging" : "chat",
    ...(messenger ? { messaging_channel: "messenger" } : {}),
    user_data: user, custom_data: custom,
  };
}

/** A token is shown back only by its last 4 characters. */
export const last4 = (token: string) => token.slice(-4);

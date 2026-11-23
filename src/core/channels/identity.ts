// Pure customer-identity rules for inbound channels (no I/O). Tested in identity.test.ts.
// WhatsApp: the international phone number always leads the name. Messenger: the real Meta name, else a temporary label.

/** "+<digits>" from a WhatsApp sender id (wa_id / from). Null when it holds no digits. */
export function whatsappPhone(senderId: string): string | null {
  const d = (senderId ?? "").replace(/\D/g, "");
  return d ? `+${d}` : null;
}

/** "+201012345678 - أحمد علي", or the phone alone when there is no profile name. */
export function whatsappDisplayName(phone: string, profileName: string | null | undefined): string {
  const n = cleanName(profileName);
  return n && n !== phone ? `${phone} - ${n}` : phone;
}

/** Temporary Messenger label used only when Meta's name lookup fails. */
export function messengerPlaceholder(psid: string): string {
  return `عميل Messenger ${(psid ?? "").slice(-4)}`;
}

/** Generated labels ("عميل WhatsApp 5678", "عميل Messenger 1234") or empty names — never a real person's name. */
export function isPlaceholderName(name: string | null | undefined): boolean {
  const n = (name ?? "").trim();
  return !n || /^عميل\s+(WhatsApp|Messenger)\b/i.test(n);
}

export function cleanName(v: string | null | undefined): string | null {
  const n = (v ?? "").replace(/\s+/g, " ").trim();
  return n ? n.slice(0, 120) : null;
}

export type CustomerIdentity = { name: string; phone: string | null };

/** Identity for a brand-new customer. `fetchedName` is Meta's Messenger lookup (null on failure/timeout). */
export function newCustomerIdentity(channel: "messenger" | "whatsapp", senderId: string, profileName: string | null, fetchedName: string | null = null): CustomerIdentity {
  if (channel === "whatsapp") {
    const phone = whatsappPhone(senderId);
    if (!phone) return { name: cleanName(profileName) ?? "عميل بدون رقم", phone: null };
    return { name: whatsappDisplayName(phone, profileName), phone };
  }
  return { name: cleanName(fetchedName) ?? cleanName(profileName) ?? messengerPlaceholder(senderId), phone: null };
}

/**
 * WhatsApp auto-heal for an existing customer: returns the patch to apply, or null when the record is already right.
 * Heals when the name is a generated label, does not start with the full international number, or `phone` is empty.
 * A name the owner typed by hand is kept and the number is put in front of it.
 */
export function healWhatsApp(current: { name: string; phone: string | null }, senderId: string, profileName: string | null): Partial<CustomerIdentity> | null {
  const phone = whatsappPhone(senderId);
  if (!phone) return null;
  const name = (current.name ?? "").trim();
  const patch: Partial<CustomerIdentity> = {};
  if (!current.phone) patch.phone = phone;
  if (isPlaceholderName(name)) patch.name = whatsappDisplayName(phone, profileName);
  else if (!name.startsWith(phone)) patch.name = whatsappDisplayName(phone, name);
  else if (name === phone && cleanName(profileName)) patch.name = whatsappDisplayName(phone, profileName);
  return Object.keys(patch).length ? patch : null;
}

/** Messenger heal: only a placeholder/empty name is replaced, and only by a real fetched name. */
export function healMessenger(currentName: string, fetchedName: string | null): string | null {
  const n = cleanName(fetchedName);
  return n && isPlaceholderName(currentName) ? n : null;
}

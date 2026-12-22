import type {
  CustomerContactEntities,
  ShippingLocationEntities,
  SupersededEntityRecord,
  UniversalExtractedEntities,
} from "./types";

export function normalizeEasternDigits(value: string): string {
  return value.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

export function normalizeEgyptianPhoneNumber(phone: string): string | null {
  const digitsOnly = normalizeEasternDigits(phone).replace(/\D/g, "");
  if (digitsOnly.startsWith("00201") && digitsOnly.length === 14) return `0${digitsOnly.slice(4)}`;
  if (digitsOnly.startsWith("201") && digitsOnly.length === 12) return `0${digitsOnly.slice(2)}`;
  if (digitsOnly.startsWith("01") && digitsOnly.length === 11 && /^01[0125]\d{8}$/.test(digitsOnly)) return digitsOnly;
  if (digitsOnly.startsWith("1") && digitsOnly.length === 10 && /^1[0125]\d{8}$/.test(digitsOnly)) return `0${digitsOnly}`;
  return null;
}

function recordCorrection(history: SupersededEntityRecord[], field: string, previousValue: string | undefined, newValue: string | undefined): void {
  if (previousValue && newValue && previousValue !== newValue) {
    history.push({ field, previousValue, newValue, supersededAt: new Date().toISOString(), reason: "customer_correction" });
  }
}

export function consolidateEntities(current: UniversalExtractedEntities, incoming: Partial<UniversalExtractedEntities>): UniversalExtractedEntities {
  const supersededHistory: SupersededEntityRecord[] = [...current.supersededHistory];
  const contact: CustomerContactEntities = { ...current.contact };
  const nextContact = incoming.contact;
  if (nextContact?.phoneNumber) {
    recordCorrection(supersededHistory, "phoneNumber", contact.phoneNumber, nextContact.phoneNumber);
    contact.phoneNumber = nextContact.phoneNumber;
    const normalized = normalizeEgyptianPhoneNumber(nextContact.phoneNumber);
    if (normalized) contact.normalizedPhone = normalized;
    else delete contact.normalizedPhone;
  }
  if (nextContact?.recipientName) {
    recordCorrection(supersededHistory, "recipientName", contact.recipientName, nextContact.recipientName);
    contact.recipientName = nextContact.recipientName;
  }
  if (nextContact?.alternativePhone) contact.alternativePhone = nextContact.alternativePhone;

  const shipping: ShippingLocationEntities = { ...current.shipping };
  const nextShipping = incoming.shipping;
  if (nextShipping?.governorate) {
    recordCorrection(supersededHistory, "governorate", shipping.governorate, nextShipping.governorate);
    shipping.governorate = nextShipping.governorate;
  }
  if (nextShipping?.city) {
    recordCorrection(supersededHistory, "city", shipping.city, nextShipping.city);
    shipping.city = nextShipping.city;
  }
  if (nextShipping?.streetAddress) {
    recordCorrection(supersededHistory, "streetAddress", shipping.streetAddress, nextShipping.streetAddress);
    shipping.streetAddress = nextShipping.streetAddress;
  }
  if (nextShipping?.rawAddressText) {
    recordCorrection(supersededHistory, "rawAddressText", shipping.rawAddressText, nextShipping.rawAddressText);
    shipping.rawAddressText = nextShipping.rawAddressText;
  }
  if (nextShipping?.landmark) {
    recordCorrection(supersededHistory, "landmark", shipping.landmark, nextShipping.landmark);
    shipping.landmark = nextShipping.landmark;
  }

  return {
    contact,
    shipping,
    order: { ...current.order, ...(incoming.order ?? {}) },
    signals: { ...current.signals, ...(incoming.signals ?? {}) },
    supersededHistory,
    ...(incoming.rawUnstructuredFields ?? current.rawUnstructuredFields
      ? { rawUnstructuredFields: { ...current.rawUnstructuredFields, ...incoming.rawUnstructuredFields } }
      : {}),
    confidenceScore: incoming.confidenceScore ?? current.confidenceScore,
  };
}

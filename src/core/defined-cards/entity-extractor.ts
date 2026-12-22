import type {
  ContextualSignalEntities,
  CustomerContactEntities,
  OrderInterestEntities,
  ShippingLocationEntities,
  UniversalExtractedEntities,
} from "./types";

function westernizeDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
}

function extractPhoneNumbers(text: string): { primary?: string; alternative?: string } {
  const normalizedText = westernizeDigits(text);
  const matches = normalizedText.match(/(?:\+?20|0020|0)?1[0125]\d{8}/g);
  if (!matches?.length) return {};
  const normalizePhone = (phone: string): string => {
    const digits = phone.replace(/\D/g, "");
    if (digits.startsWith("0020") && digits.length === 14) return `0${digits.slice(4)}`;
    if (digits.startsWith("20") && digits.length === 12) return `0${digits.slice(2)}`;
    return digits.startsWith("1") && digits.length === 10 ? `0${digits}` : digits;
  };
  const phones = [...new Set(matches.map(normalizePhone))];
  const primary = phones[0];
  const alternative = phones[1];
  return { ...(primary ? { primary } : {}), ...(alternative ? { alternative } : {}) };
}

function extractNameCandidate(text: string): string | undefined {
	const match = /(?:اسمي|الاسم|معاك|أنا|باسم|بياناتي\s*[:：]?)\s+([\u0621-\u064Aa-zA-Z]+(?:\s+[\u0621-\u064Aa-zA-Z]+){1,2})/u.exec(text);
  const candidate = match?.[1]?.trim();
  return candidate && candidate.length > 2 && !/(?:كام|سعر)/u.test(candidate) ? candidate : undefined;
}

function extractShippingLocation(text: string): ShippingLocationEntities {
  const governorates = ["القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "البحر الأحمر", "البحيرة", "الفيوم", "الغربية", "الإسماعيلية", "المنوفية", "المنيا", "القليوبية", "الوادي الجديد", "السويس", "أسوان", "أسيوط", "بني سويف", "بورسعيد", "دمياط", "الشرقية", "جنوب سيناء", "كفر الشيخ", "مطروح", "الأقصر", "قنا", "شمال سيناء", "سوهاج", "طنطا", "المنصورة", "المعادي", "مدينة نصر"];
  const governorate = governorates.find((name) => text.includes(name));
  const landmarkMatch = /(?:جنب|بجوار|أمام|عند|خلف)\s+([\u0621-\u064A0-9\s]{2,30})/u.exec(text);
  const addressMatch = /(?:العنوان|عنواني|الشارع|ساكن في|ساكنة في|شحن لـ)\s*[:\-]?\s*([\u0621-\u064A0-9\s,،.]{3,80})/u.exec(text);
  const landmark = landmarkMatch?.[1]?.trim();
  const rawAddressText = addressMatch?.[1]?.trim() ?? (governorate || landmark ? text : undefined);
  return {
    ...(governorate ? { governorate } : {}),
    ...(landmark ? { landmark } : {}),
    ...(rawAddressText ? { rawAddressText } : {}),
  };
}

function extractOrderInterest(text: string): OrderInterestEntities {
  const normalized = westernizeDigits(text);
  let quantity: number | undefined;
  if (/(?:قطعتين|اتنين|\b2\b)/u.test(normalized)) quantity = 2;
  else if (/(?:تلات قطع|تلاتة|\b3\b)/u.test(normalized)) quantity = 3;
  else if (/(?:واحدة|قطعة|\b1\b)/u.test(normalized)) quantity = 1;
  const priceMatch = /(?:بكام|سعره|بـ|سعر)\s*([0-9]+)/u.exec(normalized);
  const parsedPrice = priceMatch?.[1] ? Number.parseInt(priceMatch[1], 10) : undefined;
  const extractedPriceHint = parsedPrice !== undefined && parsedPrice > 10 && parsedPrice < 100000 ? parsedPrice : undefined;
  return { ...(quantity !== undefined ? { quantity } : {}), ...(extractedPriceHint !== undefined ? { extractedPriceHint } : {}) };
}

function extractContextualSignals(text: string): ContextualSignalEntities {
  const normalized = westernizeDigits(text);
  const trackingMatch = /(?:طلب رقم|أوردر رقم|كود الطلب)\s*[:\-]?\s*([a-zA-Z0-9\-]+)/u.exec(normalized);
  const orderTrackingNumber = trackingMatch?.[1]?.trim();
  const complaintMatch = /(?:مشكلة|شكوى|مشتكي)[^.!؟\n]*/u.exec(text);
  const complaintDetails = complaintMatch?.[0]?.trim();
  const discountInquiry = /(?:خصم|عرض|أوفر|كوبون)/u.test(text);
  const shippingCostInquiry = /(?:الشحن بكام|مصاريف الشحن|توصيل مجاني)/u.test(text);
  const warrantyInquiry = /(?:ضمان|استرجاع|استبدال)/u.test(text);
  return {
    ...(orderTrackingNumber ? { orderTrackingNumber } : {}),
    ...(complaintDetails ? { complaintDetails } : {}),
    ...(discountInquiry ? { discountInquiry: true } : {}),
    ...(shippingCostInquiry ? { shippingCostInquiry: true } : {}),
    ...(warrantyInquiry ? { warrantyInquiry: true } : {}),
  };
}

export function extractUniversalEntities(text: string, _productHint?: string | null): UniversalExtractedEntities {
  const phones = extractPhoneNumbers(text);
  const nameCandidate = extractNameCandidate(text);
  const contact: CustomerContactEntities = {
    ...(nameCandidate ? { recipientName: nameCandidate } : {}),
    ...(phones.primary ? { phoneNumber: phones.primary } : {}),
    ...(phones.alternative ? { alternativePhone: phones.alternative } : {}),
  };
  const shipping = extractShippingLocation(text);
  const order = extractOrderInterest(text);
  const signals = extractContextualSignals(text);
  return { contact, shipping, order, signals, supersededHistory: [], confidenceScore: 0.8 };
}

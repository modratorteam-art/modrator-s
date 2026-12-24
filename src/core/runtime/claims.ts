// Pure deterministic claim verifier: extracts numbers and promises from a proposed reply and checks them
// against the fact pack fetched from the database. Unverified claims are replaced, never sent.

export interface FactPack {
  prices: number[];
  numbers: number[];
  phones: string[];
  trustedStatements?: string[];
  deliveryPromise: string | null;
}

export interface ClaimIssue { kind: "price" | "number" | "phone" | "promise"; value: string; action: "replaced" | "removed" }
export interface VerifyResult { text: string; issues: ClaimIssue[]; ok: boolean }

const DIGIT_MAP = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
export const normalizeDigits = (s: string) => s
  .replace(/[٠-٩۰-۹]/g, (d) => String(DIGIT_MAP.indexOf(d) % 10))
  .replace(/٫/g, ".")
  .replace(/٬/g, ",");

const NUMBER = "[-−]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?";
const CURRENCY_PREFIX = "(?:e\\s*\\.\\s*g\\s*\\.\\s*p\\s*\\.?|egp|l\\s*\\.\\s*e\\s*\\.?|le|£|\\$)";
const CURRENCY_SUFFIX = "(?:ج\\s*\\.?\\s*م\\s*\\.?|ج\\s*م|جنيه(?:ًا|ا|ات)?(?:\\s+مصري|\\s+مصرى)?|ج(?![\\u0621-\\u064A])|مصري|مصرى|e\\s*\\.\\s*g\\s*\\.\\s*p\\s*\\.?|egp|l\\s*\\.\\s*e\\s*\\.?|le|pounds?|egyptian\\s+pounds?|£|\\$)";
const PRICE_RE = new RegExp(`(?:(${CURRENCY_PREFIX})\\s*(${NUMBER})|(${NUMBER})\\s*(${CURRENCY_SUFFIX}))`, "gi");
const PHONE_RE = /(?:\+?2)?01[0125]\d{8}/g;
const PROMISE_RE = /[^.!؟?\n]*(?:غدًا|غدا|بكرة|بكره|خلال\s+\d+\s*(?:ساعة|ساعات|يوم|أيام)|نفس\s+اليوم|في\s+نفس\s+اليوم|مضمون|ضمان)[^.!؟?\n]*[.!؟?]?/g;

const toNum = (s: string) => Number(s.replace(/[−,]/g, (character) => character === "−" ? "-" : ""));
const near = (a: number, list: number[]) => list.some((b) => Math.abs(a - b) < 0.005);
const priceFromMatch = (match: RegExpMatchArray): number => toNum(match[2] ?? match[3] ?? "");

export function extractPricesFromText(text: string): number[] {
  const normalized = normalizeDigits(text);
  const prices = new Set<number>();
  for (const match of normalized.matchAll(PRICE_RE)) {
    const value = priceFromMatch(match);
    if (Number.isFinite(value) && value >= 0) prices.add(value);
  }
  return [...prices];
}

export const SAFE_PRICE = "سأؤكد لك السعر الدقيق حالًا";
export const SAFE_PROMISE = "وسيتم إبلاغك بموعد التوصيل حسب سياسة الشحن";

export function verifyClaims(text: string, facts: FactPack): VerifyResult {
  const issues: ClaimIssue[] = [];
  let out = normalizeDigits(text);
  out = out.replace(PRICE_RE, (m, _prefix: string | undefined, prefixNumber: string | undefined, suffixNumber: string | undefined) => {
    const amount = toNum(prefixNumber ?? suffixNumber ?? "");
    if (near(amount, facts.prices)) return m;
    issues.push({ kind: "price", value: m.trim(), action: "replaced" });
    return SAFE_PRICE;
  });
  out = out.replace(PHONE_RE, (m) => {
    if (facts.phones.map(normalizeDigits).some((p) => p.endsWith(m.slice(-10)))) return m;
    issues.push({ kind: "phone", value: m, action: "removed" });
    return "";
  });
  out = out.replace(PROMISE_RE, (m) => {
    const statement = m.trim().replace(/[.!؟?]+$/, "").trim();
    if (facts.trustedStatements?.includes(statement)) return m;
    if (facts.deliveryPromise && m.includes(facts.deliveryPromise)) return m;
    issues.push({ kind: "promise", value: m.trim(), action: facts.deliveryPromise ? "replaced" : "removed" });
    return facts.deliveryPromise ? ` ${facts.deliveryPromise}.` : ` ${SAFE_PROMISE}.`;
  });
  return { text: out.replace(/[ \t]{2,}/g, " ").trim(), issues, ok: issues.length === 0 };
}

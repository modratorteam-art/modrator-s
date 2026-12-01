// Pure deterministic claim verifier: extracts numbers and promises from a proposed reply and checks them
// against the fact pack fetched from the database. Unverified claims are replaced, never sent.

export interface FactPack {
  prices: number[];            // every price the facts contain (items + variants + shipping)
  numbers: number[];           // other allowed numbers (sizes, stock, durations stated by policy)
  phones: string[];            // allowed phone numbers
  trustedStatements?: string[]; // literal statements saved by the owner, not model-generated
  deliveryPromise: string | null; // policy wording for delivery time, null when no policy
}

export interface ClaimIssue { kind: "price" | "number" | "phone" | "promise"; value: string; action: "replaced" | "removed" }
export interface VerifyResult { text: string; issues: ClaimIssue[]; ok: boolean }

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
export const normalizeDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));

const CURRENCY = "(?:ج\\.?م|جنيه|جنيهًا|جنيها|EGP|LE|L\\.E)";
const PRICE_RE = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${CURRENCY}`, "gi");
const PHONE_RE = /(?:\+?2)?01[0125]\d{8}/g;
const PROMISE_RE = /[^.!؟?\n]*(?:غدًا|غدا|بكرة|بكره|خلال\s+\d+\s*(?:ساعة|ساعات|يوم|أيام)|نفس\s+اليوم|في\s+نفس\s+اليوم|مضمون|ضمان)[^.!؟?\n]*[.!؟?]?/g;

const toNum = (s: string) => Number(s.replace(/,/g, ""));
const near = (a: number, list: number[]) => list.some((b) => Math.abs(a - b) < 0.005);

export const SAFE_PRICE = "سأؤكد لك السعر الدقيق حالًا";
export const SAFE_PROMISE = "وسيتم إبلاغك بموعد التوصيل حسب سياسة الشحن";

export function verifyClaims(text: string, facts: FactPack): VerifyResult {
  const issues: ClaimIssue[] = [];
  let out = normalizeDigits(text);
  out = out.replace(PRICE_RE, (m, n: string) => {
    if (near(toNum(n), facts.prices)) return m;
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

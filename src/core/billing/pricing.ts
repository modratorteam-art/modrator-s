// Pure AI pricing math. Mirrors the SQL in public.ai_hold / public.ai_settle exactly — change both together.
// Rounding rule: rates are never rounded; the gross charge is rounded half-up ONCE to 4 decimals (0.0001 EGP),
// then the user share is rounded once to 4 decimals and Rady Ads support = gross − user (so the three always add up).

export type PriceSource = "provider_actual" | "configured_rate" | "estimated" | "unavailable";
export type Funding = "free" | "trial" | "paid";

const SCALE = 10_000;
/** Half-up rounding to 4 decimals, robust to binary float noise. */
export function round4(v: number): number {
  const s = Math.sign(v) || 1;
  return (s * Math.round(Math.abs(v) * SCALE + 1e-9)) / SCALE;
}

/** Sale price in EGP per 1M tokens = provider USD per 1M × (1 + margin/100) × fx. */
export function sellRatePerM(usdPerM: number, marginPercent: number, usdToEgp: number): number {
  if (usdPerM < 0 || marginPercent < 0 || usdToEgp <= 0) throw new Error("invalid pricing input");
  return usdPerM * (1 + marginPercent / 100) * usdToEgp;
}

export interface RateSnapshot { inputEgpPerM: number; outputEgpPerM: number; supportPercent: number }

/** Gross charge before support for actual token counts. */
export function grossCharge(inputTokens: number, outputTokens: number, r: Pick<RateSnapshot, "inputEgpPerM" | "outputEgpPerM">): number {
  if (inputTokens < 0 || outputTokens < 0) throw new Error("invalid usage");
  return round4((inputTokens * r.inputEgpPerM + outputTokens * r.outputEgpPerM) / 1_000_000);
}

/** Split a gross charge between the user and Rady Ads support. */
export function splitSupport(gross: number, supportPercent: number): { user: number; support: number } {
  if (supportPercent < 0 || supportPercent > 100) throw new Error("invalid support percent");
  const user = round4(gross * (1 - supportPercent / 100));
  return { user, support: round4(gross - user) };
}

/**
 * Settlement of a paid hold. Overrun policy: collect at most hold + free balance; the rest is uncollected
 * (absorbed by the platform) so the balance never goes negative.
 */
export function settlePaid(a: { gross: number; supportPercent: number; held: number; freeBalance: number }) {
  const { user, support } = splitSupport(a.gross, a.supportPercent);
  const collected = round4(Math.min(user, a.held + Math.max(a.freeBalance, 0)));
  return { user, support, collected, uncollected: round4(user - collected), released: round4(Math.max(a.held - collected, 0)) };
}

/** Which balance funds the next operation. */
export function chooseFunding(a: { pricingEnabled: boolean; hasRate: boolean; trialTokens: number; available: number; estimate: number }): Funding | "insufficient" {
  if (!a.pricingEnabled || !a.hasRate) return "free";
  if (a.trialTokens > 0) return "trial";
  return a.available >= a.estimate ? "paid" : "insufficient";
}

/** Only provider-reported cost is "actual"; margin/profit is unknown otherwise. */
export const isActualCost = (s: PriceSource) => s === "provider_actual";

/** Rough input-token estimate for a prompt (Arabic-heavy text ≈ 2 chars/token), bounded. */
export function estimateInputTokens(chars: number, cap = 40_000): number {
  return Math.max(500, Math.min(cap, Math.ceil(chars / 2) + 1500));
}

export const SUPPORT_ERRORS: Record<string, string> = {
  code_invalid: "الكود غير صحيح",
  code_inactive: "هذا الكود موقوف",
  code_expired: "انتهت صلاحية هذا الكود",
  code_already_used: "تم تفعيل هذا الكود من قبل لهذا الحساب",
  code_exhausted: "وصل الكود إلى الحد الأقصى للتفعيل",
  code_percent_out_of_range: "نسبة الدعم في الكود خارج الحدود المسموح بها",
  not_allowed: "التفعيل متاح لمالك الحساب أو المدير فقط",
};
export function supportErrorMessage(raw: string): string {
  const k = Object.keys(SUPPORT_ERRORS).find((x) => raw.includes(x)) ?? (raw.includes("not allowed") ? "not_allowed" : null);
  return k ? SUPPORT_ERRORS[k]! : "تعذر تفعيل الكود";
}

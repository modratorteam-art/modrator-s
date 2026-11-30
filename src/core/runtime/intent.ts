// Pure intent rules: the AI classifier's output is validated here; anything outside the known set falls back safely.
export const INTENTS = ["product_inquiry", "purchase", "order_status", "complaint", "shipping", "greeting", "other"] as const;
export type Intent = (typeof INTENTS)[number];
export const INTENT_LABEL: Record<Intent, string> = {
  product_inquiry: "استفسار عن منتج", purchase: "رغبة في الشراء", order_status: "متابعة طلب", complaint: "شكوى",
  shipping: "شحن وتوصيل", greeting: "تحية", other: "أخرى",
};
/** Intents that must go to a human instead of an automatic reply. */
export const HUMAN_INTENTS = new Set<Intent>(["complaint"]);

export function parseIntent(raw: Record<string, unknown>): { intent: Intent; confidence: number; product: string | null } {
  const i = String(raw["intent"] ?? "");
  const intent = (INTENTS as readonly string[]).includes(i) ? (i as Intent) : "other";
  const c = Number(raw["confidence"]);
  const p = typeof raw["product"] === "string" && raw["product"].trim() ? raw["product"].trim() : null;
  return { intent, confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0, product: p };
}
/** Below this confidence the engine does not guess: it asks a clarifying question. */
export const MIN_CONFIDENCE = 0.55;

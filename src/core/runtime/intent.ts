// Pure intent rules: the AI classifier's output is validated here; anything outside the known set falls back safely.
export const INTENTS = ["product_inquiry", "purchase", "order_status", "complaint", "shipping", "greeting", "other"] as const;
export type Intent = (typeof INTENTS)[number];
export const INTENT_LABEL: Record<Intent, string> = {
  product_inquiry: "استفسار عن منتج", purchase: "رغبة في الشراء", order_status: "متابعة طلب", complaint: "شكوى",
  shipping: "شحن وتوصيل", greeting: "تحية", other: "أخرى",
};
/** Intents that must go to a human instead of an automatic reply. */
export const HUMAN_INTENTS = new Set<Intent>(["complaint"]);

export interface ParsedIntent { intent: Intent; confidence: number; product: string | null }

export function parseIntent(raw: Record<string, unknown>): ParsedIntent {
  const i = String(raw["intent"] ?? "");
  const intent = (INTENTS as readonly string[]).includes(i) ? (i as Intent) : "other";
  const c = Number(raw["confidence"]);
  const p = typeof raw["product"] === "string" && raw["product"].trim() ? raw["product"].trim() : null;
  return { intent, confidence: Number.isFinite(c) ? Math.max(0, Math.min(1, c)) : 0, product: p };
}

const normalize = (s: string) => s.trim().toLowerCase()
  .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[\u064B-\u0652ـ]/g, "").replace(/\s+/g, " ");

/** A complaint about a received order/product still goes to a human; challenging the bot's product answer does not. */
export function isConversationalObjection(message: string): boolean {
  const m = normalize(message);
  if (/(استلمت|استلمنا|وصل|وصلني|الطلب|الاوردر|الشحنه|الشحنة|تالف|مكسور|عيب صناع|فلوس|دفعت|الدفع)/.test(m)) return false;
  return /(ازاي|ليه|طيب)/.test(m) && /(بتقول|بتقوللي|قولت|قلت|ردك|كلامك|مش لاقي|مش عارف|مش عندك)/.test(m);
}

/** Code-level safety net for the exact confusion that must never trigger the complaint handover. */
export function guardConversationalIntent(parsed: ParsedIntent, message: string): ParsedIntent {
  if (parsed.intent !== "complaint" || !isConversationalObjection(message)) return parsed;
  return { ...parsed, intent: "product_inquiry", confidence: Math.max(parsed.confidence, 0.8) };
}
/** Below this confidence the engine does not guess: it asks a clarifying question. */
export const MIN_CONFIDENCE = 0.55;

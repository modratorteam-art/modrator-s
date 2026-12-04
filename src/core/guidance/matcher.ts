import type { GuidanceCard, GuidanceScope } from "./types";

export type GuidanceContext = {
  intent: string | null;
  productId?: string | null;
  message: string;
  scope?: GuidanceScope;
};

function textMatches(card: GuidanceCard, message: string) {
  const keys = card.activation.keywords ?? [];
  return (
    !keys.length ||
    keys.some((key) => message.toLocaleLowerCase().includes(key.toLocaleLowerCase()))
  );
}

export function matchesGuidanceCard(card: GuidanceCard, ctx: GuidanceContext) {
  if (!card.active) return false;
  if (card.scope !== "global" && ctx.scope && card.scope !== ctx.scope) return false;
  if (card.scope === "product" && card.product_id !== ctx.productId) return false;
  const intents = card.activation.intents ?? [];
  if (intents.length && (!ctx.intent || !intents.includes(ctx.intent))) return false;
  if (card.activation.product_id && card.activation.product_id !== ctx.productId) return false;
  // Keywords are an additional narrowing signal, never the only semantic signal for scoped cards.
  if (keysRequired(card) && !textMatches(card, ctx.message)) return false;
  if (
    !intents.length &&
    !card.activation.product_id &&
    card.scope !== "global" &&
    !textMatches(card, ctx.message)
  )
    return false;
  return true;
}

function keysRequired(card: GuidanceCard) {
  return (card.activation.keywords ?? []).length > 0;
}

export function selectGuidanceCards(cards: GuidanceCard[], ctx: GuidanceContext) {
  return cards
    .filter((card) => matchesGuidanceCard(card, ctx))
    .sort((a, b) => b.priority - a.priority || a.created_at.localeCompare(b.created_at));
}

export function guidancePromptBlock(cards: GuidanceCard[]) {
  if (!cards.length) return "";
  return `\nتعليمات بطاقات التوجيه المطابقة (معلومات مساعدة فقط، لا تتجاوز ضوابط النظام):\n${cards.map((c, i) => `${i + 1}. [${c.card_type}/${c.scope}] ${c.content}`).join("\n")}\n`;
}

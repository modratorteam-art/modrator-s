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
  const intents = card.activation.intents ?? [];
  const keywords = card.activation.keywords ?? [];
  const hasScope = card.scope !== "global";
  const hasIntents = intents.length > 0;
  const hasKeywords = keywords.length > 0;
  const hasProduct = Boolean(
    card.activation.product_id || (card.scope === "product" && card.product_id),
  );
  const totalSignals =
    Number(hasScope) + Number(hasIntents) + Number(hasKeywords) + Number(hasProduct);

  if (card.scope === "global" && totalSignals === 0) return true;
  if (totalSignals === 0) return false;

  const matchedSignals =
    Number(hasScope && (!ctx.scope || card.scope === ctx.scope)) +
    Number(hasIntents && !!ctx.intent && intents.includes(ctx.intent)) +
    Number(hasKeywords && textMatches(card, ctx.message)) +
    Number(
      hasProduct &&
        !!ctx.productId &&
        (card.activation.product_id === ctx.productId || card.product_id === ctx.productId),
    );
  return matchedSignals / totalSignals >= 0.5;
}

export function selectGuidanceCards(cards: GuidanceCard[], ctx: GuidanceContext) {
  return cards
    .filter((card) => matchesGuidanceCard(card, ctx))
    .sort((a, b) => b.priority - a.priority || a.created_at.localeCompare(b.created_at));
}

export function guidancePromptBlock(cards: GuidanceCard[]) {
  if (!cards.length) return "";
  const facts = cards.filter((card) => card.card_type === "conditional_fact");
  const behavior = cards.filter((card) => card.card_type === "behavior_rule");
  const routing = cards.filter((card) => card.card_type === "routing_override");
  const section = (title: string, items: GuidanceCard[]) =>
    items.length
      ? `${title}:\n${items.map((card) => `- [${card.scope}] ${card.content}`).join("\n")}\n`
      : "";
  return `\nبطاقات التوجيه المطابقة (لا تتجاوز ضوابط الحقائق والأسعار أو تنفذ إجراءات):\n${section("حقائق مشروطة — استخدمها فقط عند تحقق شرطها", facts)}${section("قواعد سلوكية لصياغة الرد K17 — لا تعدل الحقائق أو السياسات", behavior)}${section("بيانات توجيه المسار (الإحالة ينفذها الكود فقط)", routing)}`;
}

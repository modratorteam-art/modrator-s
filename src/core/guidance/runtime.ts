import type { GuidanceCard } from "./types";
import { matchesGuidanceCard } from "./matcher";

/** Return a configured default only for an ambiguous product/purchase request. */
export function defaultProductId(
  cards: GuidanceCard[],
  context: { intent: string; message: string },
): string | null {
  if (context.intent !== "purchase" && context.intent !== "product_inquiry") return null;
  const eligible = cards
    .filter(
      (card) =>
        card.active &&
        card.target_capability === "C15.default_product" &&
        card.scope === "product" &&
        !!card.product_id &&
        matchesGuidanceCard(card, {
          intent: context.intent,
          message: context.message,
          productId: card.product_id,
        }),
    )
    .sort((a, b) => b.priority - a.priority || a.created_at.localeCompare(b.created_at));
  // Multiple equally prioritized defaults are ambiguous; never guess between products.
  if (
    eligible.length > 1 &&
    eligible[0]!.priority === eligible[1]!.priority &&
    eligible[0]!.product_id !== eligible[1]!.product_id
  )
    return null;
  return eligible[0]?.product_id ?? null;
}

export function hasGuidanceHandover(cards: GuidanceCard[]) {
  return cards.some(
    (card) =>
      card.active &&
      (card.card_type === "routing_override" || card.card_type === "behavior_rule") &&
      card.target_capability === "K11.safe_handover",
  );
}

export function trustedConditionalStatements(cards: GuidanceCard[]) {
  return cards
    .filter((card) => card.active && card.card_type === "conditional_fact")
    .map((card) => card.content);
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  guidanceExtractionSchema,
  guidanceCardInputSchema,
  type GuidanceCard,
} from "@/core/guidance/types";
import { capabilityFor, isCapabilitySupported } from "@/core/guidance/capabilities";
import {
  GUIDANCE_EXTRACTION_CONTEXT,
  GUIDANCE_EXTRACTION_INSTRUCTIONS,
} from "@/core/guidance/prompts";

function validateCard(raw: unknown) {
  const card = guidanceCardInputSchema.parse(raw);
  if (!isCapabilitySupported(card)) {
    const fallback = capabilityFor(card.card_type, card.scope);
    if (!fallback) throw new Error(`لا توجد قدرة تنفيذية مدعومة للبطاقة: ${card.title}`);
    return { ...card, target_capability: fallback.id };
  }
  if (card.card_type === "routing_override" && card.target_capability !== "K11.safe_handover") {
    throw new Error("توجيه المسار مسموح فقط للإحالة الآمنة الحالية");
  }
  return card;
}

export function fallbackGuidanceCard(sourceText: string) {
  return validateCard({
    title: "تعليمة توجيه",
    card_type: "behavior_rule",
    scope: "global",
    activation: { intents: [], keywords: [], product_id: null, scopes: ["global"] },
    content: sourceText.trim().slice(0, 10000),
    active: true,
    priority: 50,
    product_id: null,
    section: null,
    source_reference: null,
    target_capability: "K17.response_behavior",
  });
}

function parseExtractedCards(text: string, sourceText: string) {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch {
    return [fallbackGuidanceCard(sourceText)];
  }

  const parsed = guidanceExtractionSchema.safeParse(raw);
  const candidates = parsed.success
    ? parsed.data.cards
    : Array.isArray((raw as { cards?: unknown[] } | null)?.cards)
      ? ((raw as { cards: unknown[] }).cards ?? [])
      : [];
  const valid = candidates.flatMap((candidate) => {
    try {
      return [validateCard(candidate)];
    } catch {
      return [];
    }
  });
  return valid.length ? valid : [fallbackGuidanceCard(sourceText)];
}

export async function extractGuidanceCards(
  scope: { workspace_id: string; system: any },
  sourceText: string,
  key: string,
) {
  const { resolveAi } = await import("@/core/ai/lovable.server");
  const { billedAiCall } = await import("./billing.server");
  const provider = await resolveAi();
  if (!provider) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const result = await billedAiCall(
    scope,
    {
      operation: "guidance_cards_extraction",
      key,
      estInputTokens: 2500,
      estOutputTokens: 1200,
      target: { provider: provider.provider, model: provider.model },
    },
    async () => {
      const response = streamText({
        model: provider.client.responses(provider.model),
        instructions: `${GUIDANCE_EXTRACTION_INSTRUCTIONS}\n${GUIDANCE_EXTRACTION_CONTEXT}`,
        prompt: sourceText,
        maxRetries: 0,
        providerOptions:
          provider.provider === "lovable"
            ? ({ openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } as any)
            : ({ openai: { store: false } } as any),
      });
      const text = (await response.text).trim();
      const usage = await Promise.resolve(response.usage).catch(() => null);
      return {
        text,
        usage: {
          model: provider.model,
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
        },
      };
    },
    (r) => r.usage,
  );
  return parseExtractedCards(result.text, sourceText);
}

export function normalizeGuidanceCards(
  cards: unknown[],
  workspaceId: string,
  promptId: string,
  userId: string,
): GuidanceCard[] {
  return cards.map((raw) => {
    const card = validateCard(raw);
    return {
      ...card,
      workspace_id: workspaceId,
      prompt_id: promptId,
      created_by: userId,
    } as GuidanceCard;
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  guidanceExtractionSchema,
  guidanceCardInputSchema,
  guidanceScopeSchema,
} from "@/core/guidance/types";
import { capabilityFor, isCapabilitySupported } from "@/core/guidance/capabilities";
import { INTENTS } from "@/core/runtime/intent";
import {
  GUIDANCE_EXTRACTION_CONTEXT,
  GUIDANCE_EXTRACTION_INSTRUCTIONS,
} from "@/core/guidance/prompts";

function validateCard(raw: unknown) {
  const rawRecord =
    raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const invalidScope = !rawRecord || !guidanceScopeSchema.safeParse(rawRecord["scope"]).success;
  const rawActivation =
    rawRecord?.["activation"] && typeof rawRecord["activation"] === "object"
      ? (rawRecord["activation"] as Record<string, unknown>)
      : {};
  const rawIntents = Array.isArray(rawActivation["intents"]) ? rawActivation["intents"] : [];
  const sanitizedIntents = rawIntents.filter(
    (item: unknown) => typeof item === "string" && (INTENTS as readonly string[]).includes(item),
  );
  const sanitizedRaw = rawRecord
    ? { ...rawRecord, activation: { ...rawActivation, intents: sanitizedIntents } }
    : raw;
  const card = guidanceCardInputSchema.parse(
    invalidScope && rawRecord
      ? {
          ...rawRecord,
          card_type: "behavior_rule",
          scope: "global",
          target_capability: "K17.response_behavior",
          activation: { ...rawActivation, intents: sanitizedIntents, scopes: ["global"] },
        }
      : sanitizedRaw,
  );
  if (invalidScope) return card;
  if (!isCapabilitySupported(card)) {
    const fallback = capabilityFor(card.card_type, card.scope);
    if (!fallback) throw new Error(`لا توجد قدرة تنفيذية مدعومة للبطاقة: ${card.title}`);
    return { ...card, target_capability: fallback.id };
  }
  if (card.card_type === "routing_override" && card.target_capability !== "K11.safe_handover") {
    throw new Error("توجيه المسار مسموح فقط للإحالة الآمنة الحالية");
  }
  if (
    card.target_capability === "C15.default_product" &&
    (card.scope !== "product" || !card.product_id)
  ) {
    throw new Error("المنتج الافتراضي يحتاج معرّف منتج حقيقي ونطاق product");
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

export function parseExtractedCards(text: string, sourceText: string) {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch {
    raw = null;
  }
  if (!Array.isArray((raw as { cards?: unknown } | null)?.cards)) {
    // Bounded repair pass: remove common JSON wrappers and retry the existing safe parser.
    const repaired = text
      .replace(/^\s*```(?:json)?\s*/i, "")
      .replace(/\s*```\s*$/, "")
      .replace(/[“”]/g, '"')
      .trim();
    try {
      raw = extractJson(repaired);
    } catch {
      return [fallbackGuidanceCard(sourceText)];
    }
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
  catalogItems: { id: string; name: string }[] = [],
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
        prompt: `catalog_items (معرفات وأسماء حقيقية فقط، لا تحتوي أسعارًا): ${JSON.stringify(catalogItems)}\n\nتعليمات التاجر المراد تفكيكها:\n${sourceText}`,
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

export type NormalizedGuidanceCard = ReturnType<typeof guidanceCardInputSchema.parse> & {
  workspace_id: string;
  prompt_id: string;
  created_by: string;
};

export function normalizeGuidanceCards(
  cards: unknown[],
  workspaceId: string,
  promptId: string,
  userId: string,
): NormalizedGuidanceCard[] {
  return cards.map((raw) => {
    const card = validateCard(raw);
    return {
      ...card,
      workspace_id: workspaceId,
      prompt_id: promptId,
      created_by: userId,
    };
  });
}

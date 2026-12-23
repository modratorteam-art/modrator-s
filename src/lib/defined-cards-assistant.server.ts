import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  ASSISTANT_EXTRACTION_PROMPT,
  parseAssistantPlanFlexible,
  safeAppendInstruction,
  type AssistantDistributionPlan,
  type ExtractedInstructionRule,
  type InstructionDistributionPreview,
} from "@/core/defined-cards/assistant";
import { isValidCardId, getCardDefinition } from "@/core/defined-cards/registry";
import type { CardId, StoreCardContent } from "@/core/defined-cards/types";
import { getOrSeedStoreCards, updateStoreCard } from "./defined-cards.server";

type AiScope = { workspace_id: string; system: null };

function hashOfText(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function parseAssistantPlan(text: string): AssistantDistributionPlan {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (error) {
    console.warn("[defined-cards][ai-validation]", { node: "A02", reason: "INVALID_JSON", rawSnippet: text.slice(0, 300) });
    throw error;
  }
  const parsed = parseAssistantPlanFlexible(raw);
  if (parsed.droppedCount > 0) console.warn("[defined-cards][ai-validation]", { node: "A02", reason: "FILTERED_INVALID_RULES", droppedCount: parsed.droppedCount, issues: parsed.issues.slice(0, 10) });
  return { rules: parsed.rules.filter((rule) => isValidCardId(rule.cardId)) };
}

export async function extractMerchantInstructions(
  scope: AiScope,
  merchantText: string,
): Promise<AssistantDistributionPlan> {
  const source = merchantText.trim();
  if (!source) throw new Error("اكتب تعليمات التاجر أولاً");
  const [{ resolveAi }, { billedAiCall }] = await Promise.all([
    import("@/core/ai/lovable.server"),
    import("./billing.server"),
  ]);
  const provider = await resolveAi();
  if (!provider) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const result = await billedAiCall(
    scope,
    {
      operation: "defined_cards_instructions_distribution",
      key: `cards_distribute:${scope.workspace_id}:${hashOfText(source)}`,
      estInputTokens: 2500,
      estOutputTokens: 1200,
      target: { provider: provider.provider, model: provider.model },
    },
    async () => {
      const response = streamText({
        model: provider.client.responses(provider.model),
        instructions: ASSISTANT_EXTRACTION_PROMPT,
        prompt: `تعليمات التاجر المراد تفكيكها:\n${source}`,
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
    (value) => value.usage,
  );
  return parseAssistantPlan(result.text);
}

function previewRule(
  card: StoreCardContent,
  rule: ExtractedInstructionRule,
): InstructionDistributionPreview {
  const result = safeAppendInstruction(card.instructions, rule.rule);
  return {
    cardId: card.cardId,
    cardTitle: getCardDefinition(card.cardId).nameAr,
    originalInstructions: card.instructions,
    newRule: rule.rule,
    reason: rule.reason,
    previewInstructions: result.updatedText,
    isAppended: result.isAppended,
    ...(result.reason ? { skipReason: result.reason } : {}),
  };
}

export async function previewInstructionDistribution(
  db: any,
  workspaceId: string,
  plan: AssistantDistributionPlan,
): Promise<InstructionDistributionPreview[]> {
  const cards = await getOrSeedStoreCards(db, workspaceId);
  const byId = new Map<CardId, StoreCardContent>(cards.map((card) => [card.cardId, card]));
  return plan.rules.flatMap((rule) => {
    const card = byId.get(rule.cardId);
    return card ? [previewRule(card, rule)] : [];
  });
}

export async function applyInstructionDistribution(
  db: any,
  workspaceId: string,
  items: Array<{ cardId: string; rule: string }>,
): Promise<{ updatedCards: StoreCardContent[]; skipped: InstructionDistributionPreview[] }> {
  const cards = await getOrSeedStoreCards(db, workspaceId);
  const byId = new Map<CardId, StoreCardContent>(cards.map((card) => [card.cardId, card]));
  const updatedCards: StoreCardContent[] = [];
  const skipped: InstructionDistributionPreview[] = [];
  for (const item of items) {
    if (!isValidCardId(item.cardId)) continue;
    const cardId = item.cardId as CardId;
    const card = byId.get(cardId);
    if (!card) continue;
    const result = safeAppendInstruction(card.instructions, item.rule);
    const preview: InstructionDistributionPreview = {
      cardId,
      cardTitle: getCardDefinition(cardId).nameAr,
      originalInstructions: card.instructions,
      newRule: item.rule,
      reason: "تم اعتماد القاعدة من المعاينة",
      previewInstructions: result.updatedText,
      isAppended: result.isAppended,
      ...(result.reason ? { skipReason: result.reason } : {}),
    };
    if (!result.isAppended) {
      skipped.push(preview);
      continue;
    }
    const updated = await updateStoreCard(db, workspaceId, cardId, {
      instructions: result.updatedText,
    });
    byId.set(cardId, updated);
    updatedCards.push(updated);
  }
  return { updatedCards, skipped };
}

export async function distributeAndApplyMerchantInstructions(
  db: any,
  scope: AiScope,
  merchantText: string,
): Promise<{
  updatedCards: StoreCardContent[];
  skipped: InstructionDistributionPreview[];
  summaryMessage: string;
}> {
  const plan = await extractMerchantInstructions(scope, merchantText);
  const { updatedCards, skipped } = await applyInstructionDistribution(
    db,
    scope.workspace_id,
    plan.rules.map((rule) => ({ cardId: rule.cardId, rule: rule.rule })),
  );
  const updatedNames = updatedCards.map((card) => getCardDefinition(card.cardId).nameAr).join("، ");
  const summaryMessage =
    updatedCards.length > 0
      ? `تم توزيع التوجيه بنجاح على: ${updatedNames}`
      : "لم يتم تطبيق أي إضافات جديدة (التوجيه مسجل مسبقاً أو غير مطابق).";
  return { updatedCards, skipped, summaryMessage };
}

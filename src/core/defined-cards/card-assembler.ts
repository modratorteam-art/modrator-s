import { getCardDefinition, isValidCardId } from "./registry";
import type {
  AssembleCardsInput,
  AssembledCardEntry,
  AssembledCardsOutput,
  CardEffectiveStatus,
  CardId,
  CardRole,
  StoreCardContent,
} from "./types";

/** يحدد الحالة الفعلية لمحتوى البطاقة الخاص بالمتجر. */
export function resolveCardEffectiveStatus(content: StoreCardContent | null | undefined): CardEffectiveStatus {
  if (!content) return "missing";
  if (!content.isActive) return "inactive";
  if (!content.instructions || content.instructions.trim().length === 0) return "empty";
  return "active";
}

/** يدمج التعريف الثابت مع محتوى المتجر دون تنفيذ أي إجراء. */
export function assembleCardEntry(params: {
  cardId: CardId;
  role: CardRole;
  storeContent?: StoreCardContent | null;
}): AssembledCardEntry {
  const definition = getCardDefinition(params.cardId);
  const status = resolveCardEffectiveStatus(params.storeContent);
  const instructions = status === "active" ? params.storeContent?.instructions.trim() ?? null : null;
  const examples = params.storeContent?.examples?.filter((example) => example.trim().length > 0) ?? [];

  return {
    cardId: definition.id,
    nameAr: definition.nameAr,
    category: definition.category,
    role: params.role,
    description: definition.description,
    prohibitions: [...definition.prohibitions],
    status,
    instructions,
    examples,
  };
}

/** ينسق كتلة البطاقة ويفصل بين الوصف المعماري وتعليمات التاجر. */
export function formatCardPromptBlock(entry: AssembledCardEntry): string {
  const roleLabel =
    entry.role === "primary"
      ? "بطاقة رئيسية (Primary Card)"
      : entry.role === "helper"
        ? "بطاقة مساعدة (Helper Card)"
        : entry.role === "phase"
          ? "بطاقة مرحلية (Phase Card)"
          : "بطاقة مساعدة سياقية (Contextual Helper)";

  const lines: string[] = [
    "==================================================",
    `[CARD: ${entry.cardId} — ${entry.nameAr}]`,
    `الدور: ${roleLabel}`,
    `الموضوع المعماري: ${entry.description}`,
  ];

  if (entry.prohibitions.length > 0) {
    lines.push("القيود المعمارية الصارمة:");
    for (const prohibition of entry.prohibitions) {
      lines.push(`- ${prohibition}`);
    }
  }

  lines.push("--------------------------------------------------");

  if (entry.status === "active" && entry.instructions) {
    lines.push("[STORE INSTRUCTIONS: تعليمات التاجر المعتمدة]");
    lines.push(entry.instructions);
    if (entry.examples.length > 0) {
      lines.push("أمثلة معتمدة:");
      for (const example of entry.examples) {
        lines.push(`* ${example}`);
      }
    }
  } else if (entry.status === "empty") {
    lines.push("[STORE INSTRUCTIONS: لا توجد تعليمات مخصصة من التاجر لهذه البطاقة]");
  } else if (entry.status === "inactive") {
    lines.push("[STORE INSTRUCTIONS: تعليمات التاجر لهذه البطاقة معطلة حالياً]");
  } else {
    lines.push("[STORE INSTRUCTIONS: لم يتم إعداد تعليمات لهذه البطاقة بعد]");
  }

  lines.push("==================================================");
  return lines.join("\n");
}

/** يجمع البطاقات ويفرز التوجيهات النشطة ويبني كتلة النظام؛ لا ينفذ أي عمليات حفظ أو طلبات. */
export function assembleCards(input: AssembleCardsInput): AssembledCardsOutput {
  if (!isValidCardId(input.primaryCardId)) {
    throw new Error(`Invalid primary card id: ${input.primaryCardId}`);
  }

  const primaryCard = assembleCardEntry({
    cardId: input.primaryCardId,
    role: "primary",
    ...(input.storeContents[input.primaryCardId] !== undefined
      ? { storeContent: input.storeContents[input.primaryCardId] }
      : {}),
  });

  const helperCardIds = (input.helperCardIds ?? [])
    .filter((id) => isValidCardId(id) && id !== input.primaryCardId)
    .slice(0, 3);

  const helperCards = helperCardIds.map((id) =>
    assembleCardEntry({
      cardId: id,
      role: id === "card_offers_discounts" ? "flexible" : "helper",
      ...(input.storeContents[id] !== undefined ? { storeContent: input.storeContents[id] } : {}),
    }),
  );

  const phaseCards: AssembledCardsOutput["phaseCards"] = {};
  const receptionId = input.phaseCards?.receptionCardId ?? "card_customer_reception";
  if (isValidCardId(receptionId) && receptionId !== input.primaryCardId) {
    phaseCards.reception = assembleCardEntry({
      cardId: receptionId,
      role: "phase",
      ...(input.storeContents[receptionId] !== undefined
        ? { storeContent: input.storeContents[receptionId] }
        : {}),
    });
  }

  const responseVoiceId = input.phaseCards?.responseVoiceCardId ?? "card_response_voice";
  if (isValidCardId(responseVoiceId)) {
    phaseCards.responseVoice = assembleCardEntry({
      cardId: responseVoiceId,
      role: "phase",
      ...(input.storeContents[responseVoiceId] !== undefined
        ? { storeContent: input.storeContents[responseVoiceId] }
        : {}),
    });
  }

  const activeDirectives: string[] = [];
  if (primaryCard.instructions) activeDirectives.push(primaryCard.instructions);
  for (const helper of helperCards) {
    if (helper.instructions) activeDirectives.push(helper.instructions);
  }
  if (phaseCards.reception?.instructions) activeDirectives.push(phaseCards.reception.instructions);
  if (phaseCards.responseVoice?.instructions) activeDirectives.push(phaseCards.responseVoice.instructions);

  const promptBlocks = [formatCardPromptBlock(primaryCard)];
  for (const helper of helperCards) {
    promptBlocks.push(formatCardPromptBlock(helper));
  }
  if (phaseCards.reception) promptBlocks.push(formatCardPromptBlock(phaseCards.reception));
  if (phaseCards.responseVoice) promptBlocks.push(formatCardPromptBlock(phaseCards.responseVoice));

  return {
    primaryCard,
    helperCards,
    phaseCards,
    activeDirectives,
    formattedSystemPromptBlock: promptBlocks.join("\n\n"),
  };
}

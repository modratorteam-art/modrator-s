import { consolidateEntities } from "./entity-consolidator";
import { extractUniversalEntities } from "./entity-extractor";
import type {
  AssembledCardEntry,
  ContextualInsight,
  ExecutionPlan,
  StageThreeAnalysis,
  UniversalExtractedEntities,
} from "./types";

export interface StageThreeInput {
  plan: ExecutionPlan;
  customerText: string;
  assembledCards?: {
    primaryCard?: AssembledCardEntry;
    helperCards?: AssembledCardEntry[];
  };
  previousEntities?: UniversalExtractedEntities;
  confirmedEntities?: StageThreeAnalysis["confirmedEntities"];
}

const emptyEntities = (): UniversalExtractedEntities => ({
  contact: {},
  shipping: {},
  order: {},
  signals: {},
  supersededHistory: [],
  confidenceScore: 1,
});

function synthesizeCardInsights(
  plan: ExecutionPlan,
  cards?: StageThreeInput["assembledCards"],
): ContextualInsight[] {
  const insights: ContextualInsight[] = [];
  if (!cards) return insights;

  if (cards.primaryCard && cards.primaryCard.instructions) {
    insights.push({
      topic: "توجيهات صاحب المتجر للنية الأساسية",
      sourceCardId: cards.primaryCard.cardId,
      summary: cards.primaryCard.instructions.slice(0, 100),
    });
  }

  for (const helper of cards.helperCards ?? []) {
    if (helper.instructions) {
      insights.push({
        topic: `إرشاد سياقي مساعد من ${helper.nameAr}`,
        sourceCardId: helper.cardId,
        summary: helper.instructions.slice(0, 100),
      });
    }
  }

  return insights;
}

/**
 * المرحلة 3: الاستخراج والتحليل السياقي.
 * يستلم الذكاء الاصطناعي رسالة العميل وتوجيهات الخطة ونصوص البطاقات،
 * ويستخرج الكيانات ويوحدها ويلخص الرؤى السياقية المعرفية دون أي تشغيل برمجي للبطاقات.
 */
export function analyzeAndExtractStageThree(input: StageThreeInput): StageThreeAnalysis {
  const base = input.previousEntities ?? emptyEntities();
  const rawExtracted = extractUniversalEntities(input.customerText);
  const consolidatedEntities = consolidateEntities(base, rawExtracted);
  const contextualInsights = synthesizeCardInsights(input.plan, input.assembledCards);

  return {
    entities: consolidatedEntities,
    confirmedEntities: input.confirmedEntities ?? {},
    contextualInsights,
  };
}

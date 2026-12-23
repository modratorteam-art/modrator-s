import { z } from "zod";
import { DEFINED_CARD_IDS, type CardId } from "./types";
import { getCardDefinition, isValidCardId } from "./registry";

export const extractedInstructionRuleSchema = z.object({
  cardId: z
    .string()
    .refine(isValidCardId, "معرّف البطاقة غير صالح")
    .transform((value) => value as CardId),
  rule: z.string().trim().min(5).max(1000),
  reason: z.string().trim().min(1).max(500),
});

export type ExtractedInstructionRule = z.infer<typeof extractedInstructionRuleSchema>;

export const assistantDistributionPlanSchema = z.object({
  rules: z.array(extractedInstructionRuleSchema).max(50),
});

export type AssistantDistributionPlan = z.infer<typeof assistantDistributionPlanSchema>;

export interface InstructionDistributionPreview {
  cardId: CardId;
  cardTitle: string;
  originalInstructions: string;
  newRule: string;
  reason: string;
  previewInstructions: string;
  isAppended: boolean;
  skipReason?: string;
}

export const ASSISTANT_EXTRACTION_PROMPT = `
أنت مساعد تفكيك تعليمات التاجر في Modrator. حوّل نص التاجر إلى قواعد ذرية صريحة، كل قاعدة مستقلة وقابلة للإضافة كما هي.
لا تعِد كتابة تعليمات البطاقات ولا تلخصها ولا تدمج قواعد متعددة في قاعدة واحدة.
استخدم أحد معرفات البطاقات الـ12 التالية فقط:
${DEFINED_CARD_IDS.map((id) => `- ${id}: ${getCardDefinition(id).nameAr} — ${getCardDefinition(id).description}`).join("\n")}
إذا لم ينطبق التوجيه بوضوح على بطاقة أخرى، أسقطه في card_general_topics.
ممنوع اختراع معرفات أو بطاقات جديدة. كل عنصر يجب أن يحتوي cardId وrule وreason، دون نصوص خارج JSON. أخرج JSON فقط بهذا الشكل:
{"rules":[{"cardId":"card_shipping_policy","rule":"قاعدة ذرية واضحة","reason":"سبب الربط"}]}
`;

export function parseAssistantPlanFlexible(raw: unknown): {
  rules: ExtractedInstructionRule[];
  droppedCount: number;
  issues: string[];
} {
  const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" && "rules" in raw && Array.isArray(raw.rules) ? raw.rules : null;
  if (!items) throw new Error("تنسيق خطة توزيع التعليمات غير صالح");
  const rules: ExtractedInstructionRule[] = [];
  const issues: string[] = [];
  let droppedCount = 0;
  for (const [index, item] of items.entries()) {
    const value = item && typeof item === "object" ? item as Record<string, unknown> : {};
    const candidate = { cardId: typeof value["cardId"] === "string" ? value["cardId"].trim().toLowerCase() : "", rule: typeof value["rule"] === "string" ? value["rule"].trim() : "", reason: typeof value["reason"] === "string" && value["reason"].trim() ? value["reason"].trim() : "توجيه مضاف من نص التاجر" };
    const parsed = extractedInstructionRuleSchema.safeParse(candidate);
    if (!parsed.success) { droppedCount += 1; issues.push(`العنصر ${index + 1}: ${parsed.error.issues[0]?.message ?? "غير صالح"}`); }
    else if (rules.length < 50) rules.push(parsed.data);
  }
  return { rules, droppedCount, issues };
}

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("ar")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[\s\u200f\u200e]+/g, " ")
    .replace(/[.,،؛:!?؟()[\]{}"'`]/g, "")
    .trim();
}

function tokenSimilarity(left: string, right: string): number {
  const a = new Set(normalize(left).split(" ").filter(Boolean));
  const b = new Set(normalize(right).split(" ").filter(Boolean));
  if (!a.size || !b.size) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  return intersection / Math.max(a.size, b.size);
}

export function safeAppendInstruction(
  existingInstructions: string,
  newRule: string,
): { updatedText: string; isAppended: boolean; reason?: string } {
  const trimmedRule = newRule.trim();
  const normalizedExisting = normalize(existingInstructions);
  const normalizedRule = normalize(trimmedRule);
  if (!normalizedRule)
    return { updatedText: existingInstructions, isAppended: false, reason: "القاعدة فارغة" };
  if (normalizedExisting.includes(normalizedRule) || normalizedRule.includes(normalizedExisting)) {
    return {
      updatedText: existingInstructions,
      isAppended: false,
      reason: "القاعدة موجودة بالفعل",
    };
  }
  const existingRules = existingInstructions.split(/\n+/).filter(Boolean);
  if (existingRules.some((rule) => tokenSimilarity(rule, trimmedRule) >= 0.92)) {
    return {
      updatedText: existingInstructions,
      isAppended: false,
      reason: "القاعدة مكررة بدرجة تطابق عالية",
    };
  }
  return {
    updatedText: `${existingInstructions}\n\n• توجيه إضافي: ${trimmedRule}`,
    isAppended: true,
  };
}

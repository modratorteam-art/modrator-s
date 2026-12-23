import { describe, expect, it } from "vitest";
import { assistantDistributionPlanSchema, parseAssistantPlanFlexible, safeAppendInstruction } from "./assistant";

const existing = "رحّب بالعميل باختصار. لا تذكر منتجاً أو سعراً من نفسك.";

describe("defined cards assistant", () => {
  it("appends a new instruction with the required marker", () => {
    const result = safeAppendInstruction(existing, "اكتب بالعامية المصرية المهذبة.");
    expect(result.isAppended).toBe(true);
    expect(result.updatedText).toBe(`${existing}\n\n• توجيه إضافي: اكتب بالعامية المصرية المهذبة.`);
  });

  it("preserves every character of the original instruction", () => {
    const result = safeAppendInstruction(existing, "اسأل سؤالاً واحداً عند غموض الطلب.");
    expect(result.updatedText.startsWith(existing)).toBe(true);
    expect(result.updatedText.slice(0, existing.length)).toBe(existing);
  });

  it("does not append an exact or highly similar duplicate", () => {
    expect(safeAppendInstruction(existing, existing).isAppended).toBe(false);
    expect(
      safeAppendInstruction(existing, "رحب بالعميل باختصار لا تذكر منتجاً أو سعراً من نفسك")
        .isAppended,
    ).toBe(false);
  });

  it("rejects identifiers outside the twelve-card registry", () => {
    const parsed = assistantDistributionPlanSchema.safeParse({
      rules: [{ cardId: "card_13", rule: "قاعدة جديدة واضحة", reason: "غير صالح" }],
    });
    expect(parsed.success).toBe(false);
  });

  it("accepts only the closed card identifiers", () => {
    const parsed = assistantDistributionPlanSchema.safeParse({
      rules: [
        {
          cardId: "card_shipping_policy",
          rule: "اذكر رسوم الشحن المسجلة فقط",
          reason: "سياسة الشحن",
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });
  it("filters invalid flexible rules while keeping valid ones", () => {
    const result = parseAssistantPlanFlexible({ rules: [
      { cardId: " CARD_SHIPPING_POLICY ", rule: " اذكر رسوم الشحن المسجلة فقط ", reason: "سياسة الشحن" },
      { cardId: "card_unknown", rule: "قاعدة صحيحة بما يكفي" },
      { cardId: "card_general_topics", rule: "قص" },
    ] });
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]?.reason).toBe("سياسة الشحن");
    expect(result.droppedCount).toBe(2);
  });

  it("accepts a direct array and supplies the default reason", () => {
    const result = parseAssistantPlanFlexible([{ cardId: "card_general_topics", rule: "استخدم أسلوبًا عامًا واضحًا" }]);
    expect(result.rules[0]?.reason).toBe("توجيه مضاف من نص التاجر");
  });

});

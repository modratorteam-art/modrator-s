import { describe, expect, it } from "vitest";
import { assistantDistributionPlanSchema, safeAppendInstruction } from "./assistant";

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
});

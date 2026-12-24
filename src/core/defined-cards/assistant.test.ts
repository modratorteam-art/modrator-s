import { describe, expect, it } from "vitest";
import {
  assistantDistributionPlanSchema,
  buildAssistantExtractionPrompt,
  findMatchingShippingRegion,
  findMatchingVariantByName,
  parseAssistantPlanFlexible,
  parseExtendedAssistantPlanFlexible,
  safeAppendInstruction,
} from "./assistant";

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

  it("rejects identifiers outside the ten-card registry", () => {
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
    const result = parseAssistantPlanFlexible({
      rules: [
        {
          cardId: " CARD_SHIPPING_POLICY ",
          rule: " اذكر رسوم الشحن المسجلة فقط ",
          reason: "سياسة الشحن",
        },
        { cardId: "card_unknown", rule: "قاعدة صحيحة بما يكفي" },
        { cardId: "card_customer_reception", rule: "قص" },
      ],
    });
    expect(result.rules).toHaveLength(1);
    expect(result.rules[0]?.reason).toBe("سياسة الشحن");
    expect(result.droppedCount).toBe(2);
  });

  it("accepts a direct array and supplies the default reason", () => {
    const result = parseAssistantPlanFlexible([
      { cardId: "card_offers_discounts", rule: "استخدم أسلوبًا عامًا واضحًا" },
    ]);
    expect(result.rules[0]?.reason).toBe("توجيه مضاف من نص التاجر");
  });

  it("keeps legacy rules and parses Arabic-indic digits in action prices", () => {
    const legacy = parseExtendedAssistantPlanFlexible({
      rules: [
        { cardId: "card_offers_discounts", rule: "استخدم أسلوبًا عامًا واضحًا", reason: "توجيه عام" },
      ],
    });
    expect(legacy.rules).toHaveLength(1);
    expect(legacy.shippingActions).toEqual([]);
    expect(legacy.catalogActions).toEqual([]);

    const extended = parseExtendedAssistantPlanFlexible({
      shippingActions: [{ type: "set_default_fee", price: "٧٥", reason: "تحديث الرسم" }],
      catalogActions: [
        { type: "update_product_price", itemId: "item-1", price: "٧٥", reason: "تحديث السعر" },
      ],
    });
    expect(extended.shippingActions[0]).toMatchObject({ type: "set_default_fee", price: 75 });
    expect(extended.catalogActions[0]).toMatchObject({ type: "update_product_price", price: 75 });
  });

  it("rejects create_product while preserving valid catalog actions", () => {
    const result = parseExtendedAssistantPlanFlexible({
      catalogActions: [
        { type: "create_product", name: "منتج جديد" },
        { type: "update_product_price", itemId: "item-1", price: 80, reason: "تحديث سعر موجود" },
      ],
    });
    expect(result.catalogActions).toHaveLength(1);
    expect(result.rejectedRequests).toContainEqual(
      expect.objectContaining({ kind: "create_product_forbidden" }),
    );
    expect(result.droppedCount).toBe(0);
  });

  it("filters invalid actions individually without dropping valid actions", () => {
    const result = parseExtendedAssistantPlanFlexible({
      shippingActions: [
        {
          type: "update_region_price",
          regionId: null,
          name: null,
          price: 20,
          reason: "مفقود المعرف",
        },
        { type: "set_default_fee", price: 0, reason: "سعر صالح" },
      ],
      catalogActions: [
        { type: "update_product_price", itemId: "item-1", price: -1, reason: "سعر سالب" },
        {
          type: "update_variant",
          itemId: "item-1",
          variantId: "v-1",
          name: null,
          price: null,
          notes: null,
          reason: "بلا تغيير",
        },
      ],
    });
    expect(result.shippingActions).toHaveLength(1);
    expect(result.catalogActions).toHaveLength(0);
    expect(result.droppedCount).toBe(3);
    expect(result.issues).toHaveLength(3);
  });

  it("matches shipping regions across Arabic spelling, spacing, and punctuation variants", () => {
    const regions = [
      { id: "alex", name: "الإسكندرية", price: 65 },
      { id: "cairo", name: "القاهرة", price: 50 },
    ];
    expect(findMatchingShippingRegion(regions, null, "الاسكندرية")?.id).toBe("alex");
    expect(findMatchingShippingRegion(regions, null, "القاهره")?.id).toBe("cairo");
    expect(findMatchingShippingRegion(regions, null, "القاهرة")?.id).toBe("cairo");
  });

  it("matches duplicate variant names using Arabic normalization", () => {
    const variants = [
      { id: "v-1", itemId: "item-1", name: "أسود - كبير", price: 100, notes: null },
    ];
    expect(findMatchingVariantByName(variants, "اسود كبير")?.id).toBe("v-1");
  });

  it("includes live shipping and product context and forbids new products and duplicate regions", () => {
    const prompt = buildAssistantExtractionPrompt({
      defaultShippingFee: 75,
      regions: [{ id: "region-1", name: "طنطا", price: 60 }],
      products: [
        {
          id: "item-1",
          name: "قميص",
          price: 399,
          description: null,
          variants: [{ id: "variant-1", itemId: "item-1", name: "أسود", price: 420, notes: null }],
        },
      ],
    });
    expect(prompt).toContain("75");
    expect(prompt).toContain("[region-1] طنطا: 60");
    expect(prompt).toContain("[item-1] قميص (السعر: 399)");
    expect(prompt).toContain("[variant-1] أسود (السعر: 420)");
    expect(prompt).toContain("ممنوع إنشاء منتج جديد نهائياً");
    expect(prompt).toContain("إذا كانت موجودة بالفعل");
  });
});

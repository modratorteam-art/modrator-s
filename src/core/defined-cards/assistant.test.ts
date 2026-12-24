import { describe, expect, it } from "vitest";
import {
  ASSISTANT_EXTRACTION_PROMPT,
  assistantDistributionPlanSchema,
  buildAssistantExtractionPrompt,
  matchesCustomerSearch,
  normalizePhoneDigits,
  parseExtractedManualOrderFlexible,
  findMatchingShippingRegion,
  findMatchingVariantByName,
  parseAssistantPlanFlexible,
  parseExtendedAssistantPlanFlexible,
  safeAppendInstruction,
  scopeRuleToProduct,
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

  it("requires complete understanding, clear rewriting, and no omission in both extraction prompts", () => {
    const prompt = buildAssistantExtractionPrompt({
      defaultShippingFee: null,
      regions: [],
      products: [],
    });
    for (const value of [ASSISTANT_EXTRACTION_PROMPT, prompt]) {
      expect(value).toContain("فهم");
      expect(value).toContain("إعادة صياغته");
      expect(value).toContain("واضح");
      expect(value).toContain("تقسيمه");
      expect(value).toContain("ممنوع");
      expect(value).toContain("تلخيص");
      expect(value).toContain("حذف");
      expect(value).toContain("أي عنصر");
      expect(value).toContain("مثال");
      expect(value).toContain("شرط");
    }
  });

  it("preserves detailed rules, descriptions, and variant notes up to 4000 characters", () => {
    const longText = "تفصيل تاجر".repeat(180);
    const ruleResult = parseAssistantPlanFlexible({
      rules: [{ cardId: "card_shipping_policy", rule: longText, reason: "توجيه مفصل" }],
    });
    expect(ruleResult.droppedCount).toBe(0);
    expect(ruleResult.rules[0]?.rule).toBe(longText);

    const extended = parseExtendedAssistantPlanFlexible({
      catalogActions: [
        { type: "append_product_description", itemId: "item-1", text: longText, reason: "وصف" },
        {
          type: "create_variant",
          itemId: "item-1",
          name: "أسود كبير",
          price: null,
          notes: longText,
          reason: "ملاحظات متغير",
        },
        {
          type: "update_variant",
          itemId: "item-1",
          variantId: "variant-1",
          name: null,
          price: null,
          notes: longText,
          reason: "تحديث ملاحظات",
        },
      ],
    });
    expect(extended.droppedCount).toBe(0);
    expect(extended.catalogActions).toHaveLength(3);
    expect(extended.catalogActions[0]).toMatchObject({ text: longText });
    expect(extended.catalogActions[1]).toMatchObject({ notes: longText });
    expect(extended.catalogActions[2]).toMatchObject({ notes: longText });

    const overLimit = `${"x".repeat(4000)}x`;
    expect(
      parseAssistantPlanFlexible({
        rules: [{ cardId: "card_shipping_policy", rule: overLimit, reason: "طويل" }],
      }).droppedCount,
    ).toBe(1);
    const rejected = parseExtendedAssistantPlanFlexible({
      catalogActions: [
        { type: "append_product_description", itemId: "item-1", text: overLimit, reason: "طويل" },
        {
          type: "create_variant",
          itemId: "item-1",
          name: "أسود",
          price: null,
          notes: overLimit,
          reason: "طويل",
        },
        {
          type: "update_variant",
          itemId: "item-1",
          variantId: "variant-1",
          name: null,
          price: null,
          notes: overLimit,
          reason: "طويل",
        },
      ],
    });
    expect(rejected.droppedCount).toBe(3);
  });
});

describe("defined cards assistant - customer order & product scope", () => {
  it("normalizes Eastern Arabic digits, separators, and the Egyptian +20 prefix", () => {
    expect(normalizePhoneDigits("٠١٠-١٢٣٤-٥٦٧٨")).toBe("01012345678");
    expect(normalizePhoneDigits("٠١٢٠٢١٥٦٢٠٥")).toBe("01202156205");
    expect(normalizePhoneDigits("+20 10-1234-5678")).toBe("01012345678");
  });

  it("finds a customer from conversation phones alone", () => {
    expect(
      matchesCustomerSearch(
        {
          name: "عميل",
          phone: null,
          alternatePhone: null,
          conversationPhones: ["01012345678"],
        },
        "01012345678",
      ),
    ).toBe(true);
  });

  it("matches national and international phone formats and normalized Arabic names", () => {
    const customer = {
      name: "أحمد علي",
      phone: "01012345678",
      alternatePhone: null,
      conversationPhones: [],
    };
    expect(matchesCustomerSearch(customer, "+20 10-1234-5678")).toBe(true);
    expect(matchesCustomerSearch(customer, "احمد على")).toBe(true);
    expect(matchesCustomerSearch(customer, "5678")).toBe(true);
  });

  it("parses incomplete extractions safely, drops invalid items, and normalizes numeric text", () => {
    expect(parseExtractedManualOrderFlexible({})).toEqual({});
    expect(parseExtractedManualOrderFlexible({ notes: "عميل عايز شنطة" })).toEqual({
      notes: "عميل عايز شنطة",
    });
    expect(parseExtractedManualOrderFlexible("طلب ناقص بلا بيانات منظمة")).toEqual({});
    const parsed = parseExtractedManualOrderFlexible({
      shippingAmount: "٤٠",
      items: [
        { itemName: "قميص", quantity: "٢", unitPrice: "٢٥٠" },
        { itemName: "", quantity: "١" },
        { quantity: "٣" },
      ],
    });
    expect(parsed.shippingAmount).toBe(40);
    expect(parsed.items).toEqual([{ itemName: "قميص", quantity: 2, unitPrice: 250 }]);
  });

  it("adds a product prefix only to scoped rules", () => {
    expect(scopeRuleToProduct("  اتبع هذه القاعدة  ", "قميص")).toBe(
      "[يخص المنتج: قميص] اتبع هذه القاعدة",
    );
    expect(scopeRuleToProduct("[يخص المنتج: قميص] اتبع هذه القاعدة", "قميص")).toBe(
      "[يخص المنتج: قميص] اتبع هذه القاعدة",
    );
    expect(scopeRuleToProduct(" اتبع هذه القاعدة ", null)).toBe("اتبع هذه القاعدة");
  });

  it("includes target-product scope in extraction prompts only when provided", () => {
    const context = { defaultShippingFee: null, regions: [], products: [] };
    const scopedPrompt = buildAssistantExtractionPrompt({
      ...context,
      targetProduct: { id: "product-1", name: "قميص" },
    });
    expect(scopedPrompt).toContain("[product-1] قميص");
    expect(scopedPrompt).toContain("ممنوع تعديل أو إنشاء متغير أو وصف لأي منتج آخر");
    expect(buildAssistantExtractionPrompt(context)).not.toContain("نطاق التوجيه الإلزامي");
  });
});

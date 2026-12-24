import { describe, expect, it } from "vitest";
import { assembleCards, assembleCardEntry, resolveCardEffectiveStatus } from "./card-assembler";
import type { CardId, StoreCardContent } from "./types";

describe("card assembler", () => {
  const mockContent = (cardId: CardId, instructions: string, isActive = true): StoreCardContent => ({
    cardId,
    workspaceId: "ws_test_1",
    title: "عنوان مخصص",
    instructions,
    examples: ["مثال 1"],
    isActive,
    updatedAt: "2026-12-22T00:00:00.000Z",
  });

  it("correctly identifies all four card effective statuses", () => {
    expect(resolveCardEffectiveStatus(undefined)).toBe("missing");
    expect(resolveCardEffectiveStatus(null)).toBe("missing");
    expect(resolveCardEffectiveStatus(mockContent("card_customer_reception", "تعليمات", false))).toBe("inactive");
    expect(resolveCardEffectiveStatus(mockContent("card_customer_reception", "", true))).toBe("empty");
    expect(resolveCardEffectiveStatus(mockContent("card_customer_reception", "   ", true))).toBe("empty");
    expect(resolveCardEffectiveStatus(mockContent("card_customer_reception", "تعليمات التحية", true))).toBe("active");
  });

  it("assembles an active primary card with store instructions and architectural prohibitions", () => {
    const entry = assembleCardEntry({
      cardId: "card_purchase_intent",
      role: "primary",
      storeContent: mockContent("card_purchase_intent", "شجع العميل واستفسر عن تفضيلاته"),
    });

    expect(entry.cardId).toBe("card_purchase_intent");
    expect(entry.nameAr).toBe("الرغبة في الشراء");
    expect(entry.role).toBe("primary");
    expect(entry.status).toBe("active");
    expect(entry.instructions).toBe("شجع العميل واستفسر عن تفضيلاته");
    expect(entry.prohibitions).toContain("ممنوع إنشاء الطلب أو استدعاء عملية حفظ الأوردر.");
  });

  it("assembles prompt blocks separating primary, helper, and phase cards", () => {
    const result = assembleCards({
      workspaceId: "ws_test_1",
      primaryCardId: "card_product_inquiry",
      helperCardIds: ["card_shipping_policy", "card_offers_discounts"],
      storeContents: {
        card_product_inquiry: mockContent("card_product_inquiry", "وضح ميزات المنتج بدقة من الكتالوج"),
        card_shipping_policy: mockContent("card_shipping_policy", "الشحن لجميع المحافظات بـ 50 ج.م"),
        card_offers_discounts: mockContent("card_offers_discounts", "خصم 10% عند شراء قطعتين"),
        card_customer_reception: mockContent("card_customer_reception", "رحب بالعميل باسمه إن توفر"),
        card_response_voice: mockContent("card_response_voice", "استخدم أسلوباً مهنياً وودوداً"),
      },
    });

    expect(result.primaryCard.cardId).toBe("card_product_inquiry");
    expect(result.primaryCard.status).toBe("active");
    expect(result.helperCards).toHaveLength(2);
    expect(result.helperCards[0]?.cardId).toBe("card_shipping_policy");
    expect(result.helperCards[1]?.cardId).toBe("card_offers_discounts");
    expect(result.helperCards[1]?.role).toBe("flexible");
    expect(result.phaseCards.reception?.cardId).toBe("card_customer_reception");
    expect(result.phaseCards.responseVoice?.cardId).toBe("card_response_voice");

    expect(result.activeDirectives).toHaveLength(5);
    expect(result.formattedSystemPromptBlock).toContain("[CARD: card_product_inquiry — الاستفسار عن المنتجات]");
    expect(result.formattedSystemPromptBlock).toContain("[CARD: card_shipping_policy — سياسة الشحن والتوصيل]");
    expect(result.formattedSystemPromptBlock).toContain("[CARD: card_offers_discounts — العروض والخصومات]");
    expect(result.formattedSystemPromptBlock).toContain("[CARD: card_customer_reception — استقبال العميل وتحليل السياق الأولي]");
    expect(result.formattedSystemPromptBlock).toContain("[CARD: card_response_voice — طريقة وصوت الرد]");
    expect(result.formattedSystemPromptBlock).toContain("وضح ميزات المنتج بدقة من الكتالوج");
    expect(result.formattedSystemPromptBlock).toContain("خصم 10% عند شراء قطعتين");
  });

  it("tolerates missing and inactive cards without activating directives", () => {
    const result = assembleCards({
      workspaceId: "ws_test_1",
      primaryCardId: "card_customer_reception",
      helperCardIds: ["card_shipping_policy"],
      storeContents: {
        card_customer_reception: null,
        card_shipping_policy: mockContent("card_shipping_policy", "شحن سريع", false),
      },
    });

    expect(result.primaryCard.status).toBe("missing");
    expect(result.primaryCard.instructions).toBeNull();
    expect(result.helperCards[0]?.status).toBe("inactive");
    expect(result.helperCards[0]?.instructions).toBeNull();
    expect(result.activeDirectives).toHaveLength(0);
    expect(result.formattedSystemPromptBlock).toContain("لم يتم إعداد تعليمات لهذه البطاقة بعد");
    expect(result.formattedSystemPromptBlock).toContain("تعليمات التاجر لهذه البطاقة معطلة حالياً");
  });

  it("does not duplicate the reception card when it is primary", () => {
    const result = assembleCards({
      workspaceId: "ws_test_1",
      primaryCardId: "card_customer_reception",
      storeContents: {
        card_customer_reception: mockContent("card_customer_reception", "رحب بالعميل"),
        card_response_voice: mockContent("card_response_voice", "استخدم أسلوباً واضحاً"),
      },
    });

    expect(result.phaseCards.reception).toBeUndefined();
    expect(result.activeDirectives).toEqual(["رحب بالعميل", "استخدم أسلوباً واضحاً"]);
    expect(result.activeDirectives.filter((directive) => directive === "رحب بالعميل")).toHaveLength(1);
    expect(result.formattedSystemPromptBlock.match(/\[CARD: card_customer_reception/g)).toHaveLength(1);
  });

  it("caps helper cards at three and excludes the primary card", () => {
    const result = assembleCards({
      workspaceId: "ws_test_1",
      primaryCardId: "card_order_creation",
      helperCardIds: [
        "card_order_creation",
        "card_shipping_policy",
        "card_warranty_policy",
        "card_offers_discounts",
        "card_complaints",
      ],
      storeContents: {},
    });

    expect(result.helperCards).toHaveLength(3);
    expect(result.helperCards.map((card) => card.cardId)).toEqual([
      "card_shipping_policy",
      "card_warranty_policy",
      "card_offers_discounts",
    ]);
  });
});

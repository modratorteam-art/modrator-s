import { describe, expect, it } from "vitest";
import { planExecution } from "./execution-planner";
import type { ResolvedIntentOutput } from "./types";

const mockReception: ResolvedIntentOutput = {
  status: "resolved",
  primaryIntent: "purchase_intent",
  routeId: "route_purchase_intent",
  intendedProduct: { resolution: "resolved", rawMention: "هيربراش", normalizedHint: "هيربراش" },
  customerGoal: "استفسار عن السعر والشحن",
  confidence: 0.95,
  evidence: { matchedSignals: ["سعر", "شحن"], sentiment: "neutral" },
};

describe("المرحلة 2: مخطط التنفيذ التوجيهي", () => {
  it("يلزم البطاقة الرئيسية المطابقة للنية ويصدر طلبات استخراج الكيانات", () => {
    const plan = planExecution(mockReception, { text: "عايز أعرف السعر كام" });
    expect(plan.primaryCardId).toBe("card_purchase_intent");
    expect(plan.activeCardIds[0]).toBe("card_purchase_intent");
    expect(plan.requestedExtractionFields.length).toBeGreaterThan(0);
    expect(plan.requestedExtractionFields.some((f) => f.field === "phoneNumber")).toBe(true);
  });

  it("لا يولّد بطاقات مساعدة من كلمات مفتاحية في النص", () => {
    const plan = planExecution(mockReception, { text: "بكام وبتشحنوا للمنصورة بكام؟" });
    expect(plan.primaryCardId).toBe("card_purchase_intent");
    expect(plan.contextualHelperCards).toEqual([]);
  });

  it("يمرّر اختيارات I01 المعتمدة فقط ويرفض غير المتاحة والمكررة والزائدة عن 3", () => {
    const plan = planExecution(mockReception, {
      text: "",
      availableCards: ["card_shipping_policy", "card_offers_discounts", "card_warranty_policy", "card_product_inquiry"],
      candidateHelpers: [
        { cardId: "card_shipping_policy", reason: "اختيار I01" },
        { cardId: "card_offers_discounts", reason: "اختيار I01" },
        { cardId: "card_warranty_policy", reason: "اختيار I01" },
        { cardId: "card_product_inquiry", reason: "زائدة عن الحد" },
      ],
    });
    expect(plan.contextualHelperCards.map((helper) => helper.cardId)).toEqual([
      "card_shipping_policy",
      "card_offers_discounts",
      "card_warranty_policy",
    ]);
    expect(plan.contextualHelperCards.length).toBeLessThanOrEqual(3);
    expect(plan.activeCardIds.length).toBeLessThanOrEqual(4);
  });

  it("لا يدرج البطاقة الرئيسية كمساعدة لنفسها حتى لو اختارتها I01", () => {
    const plan = planExecution(
      { ...mockReception, primaryIntent: "shipping_policy" },
      {
        text: "",
        candidateHelpers: [
          { cardId: "card_shipping_policy", reason: "مطابقة للأساسية" },
          { cardId: "card_purchase_intent", reason: "اختيار I01" },
        ],
      },
    );
    expect(plan.primaryCardId).toBe("card_shipping_policy");
    expect(plan.contextualHelperCards.some((helper) => helper.cardId === "card_shipping_policy")).toBe(false);
    expect(plan.contextualHelperCards.map((helper) => helper.cardId)).toEqual(["card_purchase_intent"]);
  });

  it("يتجاهل البطاقات غير المتاحة والمكررة", () => {
    const plan = planExecution(mockReception, {
      text: "",
      availableCards: ["card_offers_discounts"],
      candidateHelpers: [
        { cardId: "card_shipping_policy", reason: "غير متاحة" },
        { cardId: "card_offers_discounts", reason: "خصم" },
        { cardId: "card_offers_discounts", reason: "تكرار" },
      ],
    });
    expect(plan.contextualHelperCards.map((helper) => helper.cardId)).toEqual(["card_offers_discounts"]);
  });

  it("يستخدم helperCardIds من الاستقبال عند غياب candidateHelpers", () => {
    const plan = planExecution(
      { ...mockReception, helperCardIds: ["card_shipping_policy"] },
      { text: "أي نص" },
    );
    expect(plan.contextualHelperCards.map((helper) => helper.cardId)).toEqual(["card_shipping_policy"]);
  });
});

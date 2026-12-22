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

describe("المحطة 5.1: مخطط التنفيذ", () => {
  it("يلزم البطاقة الرئيسية المطابقة للنية", () => {
    const plan = planExecution(mockReception, { text: "عايز أعرف السعر كام" });
    expect(plan.primaryCardId).toBe("card_purchase_intent");
    expect(plan.activeCardIds[0]).toBe("card_purchase_intent");
  });
  it("يدرج بطاقة الشحن كمساعد عند سؤال الشراء عن الشحن", () => {
    const plan = planExecution(mockReception, { text: "بكام وبتشحنوا للمنصورة بكام؟" });
    expect(plan.primaryCardId).toBe("card_purchase_intent");
    expect(plan.helperCards.some((helper) => helper.cardId === "card_shipping_policy")).toBe(true);
  });
  it("يلتزم بسقف 3 بطاقات مساعدة", () => {
    const plan = planExecution(mockReception, { text: "بكام ومعاه خصم وبتشحنوا ازاي وفيه ضمان ومواصفاته ايه وخربان؟" });
    expect(plan.helperCards.length).toBeLessThanOrEqual(3);
    expect(plan.activeCardIds.length).toBeLessThanOrEqual(4);
  });
  it("لا يدرج البطاقة الرئيسية كمساعدة لنفسها", () => {
    const plan = planExecution({ ...mockReception, primaryIntent: "shipping_policy" }, { text: "الشحن للمنصورة بكام والتوصيل كام يوم؟" });
    expect(plan.primaryCardId).toBe("card_shipping_policy");
    expect(plan.helperCards.some((helper) => helper.cardId === "card_shipping_policy")).toBe(false);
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
    expect(plan.helperCards.map((helper) => helper.cardId)).toEqual(["card_offers_discounts"]);
  });
});

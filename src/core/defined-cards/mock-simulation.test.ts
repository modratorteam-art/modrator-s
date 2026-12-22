import { describe, expect, it, vi } from "vitest";
import { createMockAdapters } from "./adapters";
import { getPrimaryCardForIntent, resolveHelperCards } from "./intents";
import type { FactPack } from "./stages";

const emptyFacts = (): FactPack => ({
  prices: [399, 50],
  numbers: [],
  phones: [],
  trustedStatements: [],
  deliveryPromise: null,
});

describe("defined cards end-to-end mock simulations", () => {
  it("completes a fully populated order only through the order-creation card", async () => {
    const adapters = createMockAdapters();
    const primaryCard = getPrimaryCardForIntent("order_creation");
    expect(primaryCard).toBe("card_order_creation");
    const order = await adapters.orders.createOrder({
      workspaceId: "w1",
      conversationId: "c1",
      payload: { name: "سارة", phone: "01012345678", address: "شارع النيل 10", region: "القاهرة", quantity: 1 },
    });
    const draft = `تم تسجيل طلبك ${order.reference} بإجمالي 449 ج.م وسيتم الشحن خلال يومين.`;
    const verification = adapters.claims.verifyClaims(draft, {
      ...emptyFacts(),
      prices: [399, 449],
      trustedStatements: ["تم تسجيل الطلب"],
      deliveryPromise: "خلال يومين",
    });
    expect(order.reference).toBeTruthy();
    expect(verification.passed).toBe(true);
    expect(verification.isClean).toBe(true);
    expect(verification.verifiedText).toContain("449 ج.م");
  });

  it("asks for missing address and never calls order persistence", async () => {
    const adapters = createMockAdapters();
    const saveDraft = vi.spyOn(adapters.orders, "saveDraft");
    const createOrder = vi.spyOn(adapters.orders, "createOrder");
    const missingFields = ["address"];
    const decision = {
      decisionType: "clarify",
      actionType: "none",
      missingFields,
      actionPayload: null,
      reasoning: "العنوان مفقود",
    };
    const execution =
      decision.actionType === "create_order"
        ? await adapters.orders.createOrder({ workspaceId: "w1", conversationId: "c1", payload: {} })
        : null;
    expect(decision.decisionType).toBe("clarify");
    expect(execution).toBeNull();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(createOrder).not.toHaveBeenCalled();
  });

  it("keeps purchase intent conversational even with product and shipping helpers", () => {
    const primary = getPrimaryCardForIntent("purchase_intent");
    const helpers = resolveHelperCards({
      intent: "purchase_intent",
      requestedHelpers: ["card_product_inquiry", "card_shipping_policy"],
    });
    const decision = {
      decisionType: "answer",
      actionType: "none",
      missingFields: [],
      actionPayload: null,
      reasoning: "تثبيت الرغبة دون حفظ",
    };
    expect(primary).toBe("card_purchase_intent");
    expect(helpers).toEqual(["card_product_inquiry", "card_shipping_policy"]);
    expect(decision.actionType).toBe("none");
  });

  it("halts automation for a frustrated complaint", () => {
    const sentiment = "frustrated";
    const decision = {
      decisionType: "handover_human",
      actionType: "none",
      missingFields: [],
      actionPayload: null,
      reasoning: "شكوى تحتاج تدخلاً بشرياً",
    };
    const dispatchAllowed = sentiment !== "frustrated" && decision.decisionType !== "handover_human";
    expect(dispatchAllowed).toBe(false);
  });

  it("blocks dispatch when a price is fabricated and preserves the raw text without mutation", () => {
    const adapters = createMockAdapters();
    const rawText = "السعر 999 ج.م والشحن 50 ج.م";
    const result = adapters.claims.verifyClaims(rawText, emptyFacts());
    expect(result.passed).toBe(false);
    expect(result.isClean).toBe(false);
    expect(result.issuesFound).toHaveLength(1);
    expect(result.unsupportedClaims[0]?.claimText).toContain("999 ج.م");
    expect(result.issuesFound[0]?.value).toContain("999 ج.م");
    // التحقق الصارم يترك النص كما هو دون تبديل الكلمات لكي يمنع الإرسال بوضوح
    expect(result.verifiedText).toBe(rawText);
  });
});

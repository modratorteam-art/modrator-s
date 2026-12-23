import { describe, expect, it } from "vitest";
import { evaluateActionDecision } from "./decision-engine";
import type { ExecutionPlan, UniversalExtractedEntities } from "./types";

const baseEntities: UniversalExtractedEntities = { contact: {}, shipping: {}, order: {}, signals: {}, supersededHistory: [], confidenceScore: 0.95 };
const makePlan = (primaryIntent: ExecutionPlan["primaryIntent"]): ExecutionPlan => {
  const primaryCardId: ExecutionPlan["primaryCardId"] = primaryIntent === "order_creation" ? "card_order_creation" : primaryIntent === "order_tracking" ? "card_order_tracking" : primaryIntent === "complaints" ? "card_complaints" : "card_purchase_intent";
  return { primaryCardId, primaryIntent, requestedExtractionFields: [], contextualHelperCards: [], activeCardIds: [primaryCardId], planningNotes: "test" };
};
const fullEntities: UniversalExtractedEntities = {
  ...baseEntities,
  contact: { recipientName: "أحمد", phoneNumber: "01012345678", normalizedPhone: "01012345678" },
  shipping: { rawAddressText: "المعادي القاهرة" },
};

describe("المحطة 5.4: محرك القرار المنظم", () => {
  it("يحظر تلخيص أو اعتماد الطلب في مسار الشراء حتى مع بيانات مكتملة", () => {
    const decision = evaluateActionDecision({ plan: makePlan("purchase_intent"), entities: fullEntities, isExplicitConfirmationReceived: true });
    expect(decision.actionType).toBe("answer_inquiry");
    expect(decision.actionType).not.toBe("commit_order_request");
    expect(decision.actionType).not.toBe("summarize_order_for_confirmation");
  });
  it("يطلب بيانات الطلب الناقصة", () => {
    const decision = evaluateActionDecision({ plan: makePlan("order_creation"), entities: baseEntities });
    expect(decision.actionType).toBe("collect_order_data");
    expect(decision.isOrderDataComplete).toBe(false);
    expect(decision.missingDataFields).toContain("phoneNumber");
  });
  it("يعتمد إنشاء الطلب مباشرة عند اكتمال البيانات دون انتظار تأكيد صريح", () => {
    const decision = evaluateActionDecision({ plan: makePlan("order_creation"), entities: fullEntities });
    expect(decision.actionType).toBe("commit_order_request");
    expect(decision.isOrderDataComplete).toBe(true);
    expect(decision.isExplicitConfirmationReceived).toBe(true);
  });
  it("يصدر قرار اعتماد موجه فقط بعد اكتمال البيانات والتأكيد الصريح", () => {
    const decision = evaluateActionDecision({ plan: makePlan("order_creation"), entities: fullEntities, isExplicitConfirmationReceived: true });
    expect(decision.actionType).toBe("commit_order_request");
  });
  it("ينتج قرار متابعة الطلب", () => {
    const decision = evaluateActionDecision({ plan: makePlan("order_tracking"), entities: baseEntities });
    expect(decision.actionType).toBe("track_order_status");
  });
  it("يصعّد الشكوى للبشر", () => {
    expect(evaluateActionDecision({ plan: makePlan("complaints"), entities: baseEntities }).actionType).toBe("escalate_to_human");
  });
});

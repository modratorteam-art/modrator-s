import { describe, expect, it } from "vitest";
import { applyStrictOrderCreationGuard, routeCustomerIntent } from "./intent-router";
import type { ClarificationNeededOutput, ResolvedIntentOutput } from "./types";

describe("deterministic intent router & order creation guard", () => {
  const mockResolved = (intent: ResolvedIntentOutput["primaryIntent"]): ResolvedIntentOutput => ({
    status: "resolved",
    primaryIntent: intent,
    routeId: `route_${intent}`,
    intendedProduct: { resolution: "unspecified", rawMention: null, normalizedHint: null },
    customerGoal: "هدف تجريبي",
    confidence: 0.95,
    evidence: { matchedSignals: ["إشارة تجريبية"], sentiment: "positive" },
  });
  it("binds primary card deterministically for resolved intent", () => {
    const result = routeCustomerIntent({ reception: mockResolved("purchase_intent"), rawText: "عايز أعرف السعر كام" });
    expect(result.status).toBe("routed");
    expect(result.primaryIntent).toBe("purchase_intent");
    expect(result.routeId).toBe("route_purchase_intent");
    expect(result.boundPrimaryCard).toBe("card_purchase_intent");
    expect(result).not.toHaveProperty("helperCards");
  });
  it("halts when clarification is needed without binding an intent card", () => {
    const clarification: ClarificationNeededOutput = {
      status: "clarification_needed",
      clarificationReason: "ambiguous_intent",
      intendedProduct: { resolution: "unspecified", rawMention: null, normalizedHint: null },
      clarificationPromptGoal: "استيضاح نية العميل",
      confidence: 0.4,
      evidence: { matchedSignals: ["غموض"], sentiment: "neutral" },
    };
    const result = routeCustomerIntent({ reception: clarification, rawText: "تمام" });
    expect(result.status).toBe("clarification_halted");
    expect(result.primaryIntent).toBeNull();
    expect(result.routeId).toBeNull();
    expect(result.boundPrimaryCard).toBeNull();
  });
  it("never downgrades order creation by word checks (I11 binds only)", () => {
    const reception = mockResolved("order_creation");
    expect(applyStrictOrderCreationGuard(reception)).toBe(reception);
    const result = routeCustomerIntent({ reception, rawText: "عايز أشتري بس لسه بسأل هو الشحن بكام؟" });
    expect(result.status).toBe("routed");
    expect(result.primaryIntent).toBe("order_creation");
    expect(result.routeId).toBe("route_order_creation");
    expect(result.boundPrimaryCard).toBe("card_order_creation");
  });
  it("never includes helper cards, offers card, or entity extraction", () => {
    const result = routeCustomerIntent({ reception: mockResolved("shipping_policy"), rawText: "بتشحنوا لمصر القديمة؟" });
    const keys = Object.keys(result);
    expect(keys).not.toContain("helperCards");
    expect(keys).not.toContain("offersCard");
    expect(keys).not.toContain("extractedEntities");
    expect(keys).not.toContain("tools");
  });
});

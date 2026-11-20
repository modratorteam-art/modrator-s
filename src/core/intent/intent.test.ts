import { describe, it, expect } from "vitest";
import { finalizeIntent, intentInputHash, normalizeIntent, type RawIntent } from "./index";

const raw = (intent: string | null, c: number, extra: Partial<RawIntent> = {}): RawIntent => ({
  primary: intent ? { intent, confidence: c } : null, sub: [], alternatives: [], evidence: ["a", "b"], missing: [], conflicts: [], next: null, ...extra,
});
const prev = (i: string | null, c = 0.8) => [{ primary_intent: i, confidence: c, state: "likely" as const }];

describe("intent engine acceptance", () => {
  it("1. inquiry → purchase interest is an update", () => {
    const e = finalizeIntent(raw("place_order", 0.8), prev("ask_price"), "t", "ecommerce");
    expect(e.changed).toBe(true); expect(e.signals).toContain("IntentUpdated"); expect(e.change_reason).toBeTruthy();
  });
  it("2. order status → cancel needs verification and human", () => {
    const e = finalizeIntent(raw("cancel_order", 0.9), prev("order_status"), "t", "ecommerce");
    expect(e.needs_human).toBe(true); expect(e.recommended_action).toBe("verify_record_then_human");
  });
  it("3. changing mind back to a previous intent is tracked", () => {
    const e = finalizeIntent(raw("ask_price", 0.75), prev("cancel_order"), "t", "ecommerce");
    expect(e.changed).toBe(true); expect(e.previous_intent).toBe("cancel_order");
  });
  it("4. multiple intents are kept as sub-intents", () => {
    const e = finalizeIntent(raw("ask_price", 0.8, { sub: [{ intent: "ask_shipping", confidence: 0.6 }] }), [], "t", "ecommerce");
    expect(e.sub_intents.map((s) => s.intent)).toEqual(["ask_shipping"]);
  });
  it("5. ambiguous message stays unresolved with missing info", () => {
    const e = finalizeIntent(raw(null, 0, { missing: ["المنتج المقصود"] }), [], "t", "ecommerce");
    expect(e.state).toBe("undetermined"); expect(e.signals).toContain("IntentUnresolved"); expect(e.missing_info.length).toBe(1);
  });
  it("6. stated words vs other evidence → conflict, human review", () => {
    const e = finalizeIntent(raw("place_order", 0.9, { conflicts: ["يقول سيشتري لكن طلب الإلغاء"] }), [], "t", "ecommerce");
    expect(e.signals).toContain("IntentConflictDetected"); expect(e.needs_human).toBe(true); expect(e.state).not.toBe("confirmed");
  });
  it("7. duplicate message produces the same fingerprint", () => {
    expect(intentInputHash("services", "كم السعر؟ ", null, "i")).toBe(intentInputHash("services", "كم  السعر؟", null, "i"));
    expect(intentInputHash("services", "كم السعر؟", null, "i")).not.toBe(intentInputHash("ecommerce", "كم السعر؟", null, "i"));
  });
  it("9. services and e-commerce intents stay separate", () => {
    expect(normalizeIntent("services", "cancel_order")).toBeNull();
    expect(normalizeIntent("ecommerce", "book_service")).toBeNull();
    expect(finalizeIntent(raw("place_order", 0.9), [], "t", "services").primary_intent).toBeNull();
  });
  it("weak new reading is not treated as a change", () => {
    const e = finalizeIntent(raw("place_order", 0.4), prev("ask_price"), "t", "ecommerce");
    expect(e.changed).toBe(false); expect(e.signals).toContain("IntentConfidenceLow");
  });
});

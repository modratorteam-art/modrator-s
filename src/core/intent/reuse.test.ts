import { describe, expect, it } from "vitest";
import { reuseIntentEvaluation } from "./reuse";
import type { Database } from "@/integrations/supabase/types";
const previous = {
  id: "eval1", conversation_id: "c1", created_at: "2026-11-16T11:00:00Z", customer_id: null,
  booking_id: null, order_id: null, event_id: "event1", model: null, input_hash: "hash",
  rules_version: "intent-v6", system: "services", workspace_id: "w1",
  primary_intent: "ask_price", sub_intents: [{ intent: "ask_details", confidence: 0.8 }], alternatives: [],
  confidence: 0.9, state: "confirmed", evidence: ["price"], contradicting_evidence: [], missing_info: [], conflicts: [],
  previous_intent: "greeting", changed: true, change_reason: "new topic", next_intent: "place_order",
  recommended_action: "answer_from_sources", needs_human: false, signals: ["IntentUpdated"], provider: "x",
  general_intent: "purchase", message_intent: "price", topic_changed: true,
  situations: [{ id: "sit1", name: "سؤال سعر", explicit: true }], needs: ["price"], item_id: "item1",
} satisfies Database["public"]["Tables"]["intent_evaluations"]["Row"];
describe("complete intent reuse", () => {
  it("retains situations", () => expect(reuseIntentEvaluation(previous, "dedupe").situations).toEqual(previous.situations));
  it("retains needs", () => expect(reuseIntentEvaluation(previous, "dedupe").needs).toEqual(["price"]));
  it("retains item identity", () => expect(reuseIntentEvaluation(previous, "dedupe").item_id).toBe("item1"));
  it("retains both intent levels", () => expect(reuseIntentEvaluation(previous, "dedupe")).toMatchObject({ general_intent: "purchase", message_intent: "price" }));
  it("retains topic metadata", () => expect(reuseIntentEvaluation(previous, "dedupe").topic_changed).toBe(true));
  it("does not replay transition signals", () => expect(reuseIntentEvaluation(previous, "dedupe")).toMatchObject({ changed: false, change_reason: null, signals: [], provider: "dedupe", previous_intent: "ask_price" }));
  it("retains remaining assessment fields", () => expect(reuseIntentEvaluation(previous, "carry")).toMatchObject({ sub_intents: previous.sub_intents, evidence: ["price"], confidence: 0.9, state: "confirmed", next_intent: "place_order", needs_human: false }));
  it("defaults legacy missing arrays safely", () => expect(reuseIntentEvaluation({ ...previous, situations: null, needs: null }, "dedupe")).toMatchObject({ situations: [], needs: [] }));
});
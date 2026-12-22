import { describe, expect, it } from "vitest";
import { evaluateActionDecision } from "./decision-engine";
import { consolidateEntities } from "./entity-consolidator";
import { extractUniversalEntities } from "./entity-extractor";
import { planExecution } from "./execution-planner";
import type { IntentId, ResolvedIntentOutput, UniversalExtractedEntities } from "./types";

interface Scenario {
  name: string;
  intent: IntentId;
  text: string;
  confirmation?: boolean;
  expected: "answer_inquiry" | "collect_order_data" | "summarize_order_for_confirmation" | "commit_order_request" | "track_order_status" | "escalate_to_human";
}

const scenarios: Scenario[] = [
  { name: "سؤال سعر المنتج", intent: "purchase_intent", text: "السيروم بكام؟", expected: "answer_inquiry" },
  { name: "سعر مع هاتف", intent: "purchase_intent", text: "السيروم بكام ورقمي 01012345678", expected: "answer_inquiry" },
  { name: "شحن مع استفسار شراء", intent: "purchase_intent", text: "بكام وبتشحنوا لطنطا؟", expected: "answer_inquiry" },
  { name: "خصم مع استفسار شراء", intent: "purchase_intent", text: "فيه كود خصم؟", expected: "answer_inquiry" },
  { name: "بيانات شحن في استفسار شراء", intent: "purchase_intent", text: "بكام؟ اسمي أحمد ورقمي 01012345678 والعنوان المعادي", expected: "answer_inquiry" },
  { name: "تأكيد شراء لا يحول مسار النية", intent: "purchase_intent", text: "عايز المنتج وعنواني القاهرة ورقمي 01012345678 اسمي علي", confirmation: true, expected: "answer_inquiry" },
  { name: "استفسار مواصفات", intent: "product_inquiry", text: "ما مواصفات المنتج؟", expected: "answer_inquiry" },
  { name: "سياسة الشحن", intent: "shipping_policy", text: "هل يوجد شحن لطنطا؟", expected: "answer_inquiry" },
  { name: "رسالة تحية", intent: "greeting", text: "السلام عليكم", expected: "answer_inquiry" },
  { name: "سياسة الضمان", intent: "warranty_policy", text: "ما سياسة الاستبدال؟", expected: "answer_inquiry" },
  { name: "موضوع عام", intent: "general_topics", text: "ممكن معلومات؟", expected: "answer_inquiry" },
  { name: "شكوى منتج", intent: "complaints", text: "عندي مشكلة في المنتج", expected: "escalate_to_human" },
  { name: "تتبع دون رقم", intent: "order_tracking", text: "أريد متابعة الطلب", expected: "track_order_status" },
  { name: "تتبع مع رقم", intent: "order_tracking", text: "طلب رقم AB123456", expected: "track_order_status" },
  { name: "طلب صريح ببيانات ناقصة", intent: "order_creation", text: "احجزلي المنتج", expected: "collect_order_data" },
  { name: "طلب مع هاتف فقط", intent: "order_creation", text: "احجزلي ورقمي 01012345678", expected: "collect_order_data" },
  { name: "طلب مع اسم وهاتف", intent: "order_creation", text: "احجزلي اسمي أحمد ورقمي 01012345678", expected: "collect_order_data" },
  { name: "بيانات مكتملة قبل التأكيد", intent: "order_creation", text: "احجزلي اسمي أحمد ورقمي 01012345678 والعنوان القاهرة", expected: "summarize_order_for_confirmation" },
  { name: "بيانات مكتملة وتأكيد", intent: "order_creation", text: "احجزلي اسمي أحمد ورقمي 01012345678 والعنوان القاهرة", confirmation: true, expected: "commit_order_request" },
  { name: "تأكيد دولي مع عنوان واسم", intent: "order_creation", text: "احجزلي اسمي أحمد ورقمي +201012345678 والعنوان القاهرة", confirmation: true, expected: "commit_order_request" },
  { name: "طلب مع عنوان محافظة فقط", intent: "order_creation", text: "احجزلي اسمي علي حسن 01112345678 الإسكندرية", expected: "summarize_order_for_confirmation" },
  { name: "طلب مع تصحيح هاتف قبل اعتماد", intent: "order_creation", text: "اسمي علي 01212345678", confirmation: true, expected: "collect_order_data" },
  { name: "استفسار شراء دون تفاصيل", intent: "purchase_intent", text: "أفكر أشتري المنتج", expected: "answer_inquiry" },
  { name: "شكوى شحن", intent: "complaints", text: "شكوى: الطلب متأخر", expected: "escalate_to_human" },
];

function reception(intent: IntentId): ResolvedIntentOutput {
  return {
    status: "resolved",
    primaryIntent: intent,
    routeId: `route_${intent}`,
    intendedProduct: { resolution: "unspecified", rawMention: null, normalizedHint: null },
    customerGoal: "اختبار تكاملي",
    confidence: 0.95,
    evidence: { matchedSignals: ["scenario"], sentiment: "neutral" },
  };
}

const emptyEntities = (): UniversalExtractedEntities => ({ contact: {}, shipping: {}, order: {}, signals: {}, supersededHistory: [], confidenceScore: 1 });

describe("محاكاة تكاملية للمرحلة الخامسة — 24 سيناريو", () => {
  it.each(scenarios)("$name", (scenario) => {
    const rawText = scenario.text;
    const plan = planExecution(reception(scenario.intent), { text: rawText });
    const extracted = extractUniversalEntities(rawText);
    const consolidated = consolidateEntities(emptyEntities(), extracted);
    const decision = evaluateActionDecision({
      plan,
      entities: consolidated,
      ...(scenario.confirmation !== undefined ? { isExplicitConfirmationReceived: scenario.confirmation } : {}),
    });
    expect(decision.actionType).toBe(scenario.expected);
    if (scenario.intent === "purchase_intent") {
      expect(decision.actionType).not.toBe("commit_order_request");
      expect(decision.actionType).not.toBe("summarize_order_for_confirmation");
    }
  });
});

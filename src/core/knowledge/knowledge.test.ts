import { describe, it, expect } from "vitest";
import { buildKnowledgeIndex, validateNeeds, validateProposal, parseStep, baseSnapshot, diffFields, MAX_NEEDS, MAX_ROUNDS, topicsFromSignals, isKnowledgeGap } from "./index";

const idx = buildKnowledgeIndex([
  { source_type: "policy", source_id: "p1", title: "سياسة الشحن" },
  { source_type: "guidance", source_id: "g1", title: "سؤال عن الشحن" },
]);

describe("knowledge assistant rules", () => {
  it("stage-1 index carries ids, titles and field names but no contents", () => {
    const s = JSON.stringify(idx);
    expect(s).toContain("p1");
    expect(idx.sources[0]).toEqual({ source_type: "policy", source_id: "p1", title: "سياسة الشحن" });
    expect(Object.keys(idx.sources[0]!)).not.toContain("content");
  });
  it("accepts only known ids and fields; rejects foreign ids", () => {
    const r = validateNeeds([{ source_type: "policy", source_id: "p1", fields: ["content", "bogus"] }, { source_type: "policy", source_id: "other-store" }], idx);
    expect(r.accepted).toEqual([{ source_type: "policy", source_id: "p1", fields: ["content"] }]);
    expect(r.rejected).toHaveLength(1);
  });
  it("caps requests", () => {
    const many = buildKnowledgeIndex(Array.from({ length: 20 }, (_, i) => ({ source_type: "guidance" as const, source_id: `k${i}`, title: "x" })));
    expect(validateNeeds(many.sources.map((s) => ({ source_type: s.source_type, source_id: s.source_id })), many).accepted).toHaveLength(MAX_NEEDS);
  });
  it("an inference alone never becomes a proposal", () => {
    const r = validateProposal({ action_type: "create", source_type: "guidance", payload: { title: "x", description: "y" }, facts: [{ text: "أظن", nature: "inferred" }] }, idx, "ecommerce");
    expect(r.ok).toBe(false);
  });
  it("update must target an existing source of this store", () => {
    expect(validateProposal({ action_type: "update", source_type: "policy", record_id: "nope", payload: { content: "c" }, facts: [{ text: "t", nature: "confirmed" }] }, idx, "ecommerce").ok).toBe(false);
    const ok = validateProposal({ action_type: "update", source_type: "policy", record_id: "p1", payload: { content: "c", policy_key: "x", hack: 1 }, facts: [{ text: "t", nature: "confirmed" }] }, idx, "ecommerce");
    expect(ok.ok && ok.proposal.payload).toEqual({ content: "c" });
  });
  it("a policy of the other account type is refused", () => {
    expect(validateProposal({ action_type: "create", source_type: "policy", payload: { policy_key: "privacy_policy", content: "c" }, facts: [{ text: "t", nature: "confirmed" }] }, idx, "ecommerce").ok).toBe(false);
  });
  it("parses data requests vs answers", () => {
    expect(parseStep({ needed_sources: [{ source_id: "p1" }] }).kind).toBe("need_data");
    expect(parseStep({ message: "تمام" })).toEqual({ kind: "answer", message: "تمام", proposals: [] });
  });
  it("base snapshot holds only changed keys; diff lists only real changes", () => {
    expect(baseSnapshot({ content: "a", title: "t" }, { content: "b" })).toEqual({ content: "a" });
    expect(diffFields("policy", { content: "a", title: "t" }, { content: "b", title: "t" })).toEqual([{ field: "content", name: "نص السياسة", before: "a", after: "b" }]);
  });

  it("stage-1 index never leaks stored contents or secrets", () => {
    const leaky = buildKnowledgeIndex([{ source_type: "policy", source_id: "p9", title: "سياسة", content: "SECRET-123", token: "tok" } as never]);
    const s = JSON.stringify(leaky);
    expect(s).not.toContain("SECRET-123");
    expect(s).not.toContain("tok\"");
  });
  it("dialogue rounds are capped at 4", () => { expect(MAX_ROUNDS).toBe(4); });
  it("needs per round are capped at 10", () => { expect(MAX_NEEDS).toBe(10); });
  it("collects unanswered held questions, falling back to the latest inbound message", () => {
    const t = topicsFromSignals([
      { id: "d1", hold_reason: "لا توجد معلومات معتمدة لهذا الطلب", question: null, fallback: "بتشحنوا أسوان؟", itemName: null },
      { id: "d2", hold_reason: null, question: "", fallback: null, itemName: null },
    ], [{ id: "c1", message_intent: "الشحن", data_status: { conflict_alert: { detected: true, reply_a: "3 أيام", reply_b: "5 أيام" } } }, { id: "c2", message_intent: null, data_status: null }]);
    expect(t.map((x) => x.origin_ref)).toEqual(["draft:d1", "conflict:c1"]);
    expect(t[0]!.context["question"]).toBe("بتشحنوا أسوان؟");
  });
  it("technical holds (repetition, AI down, superseded) never become knowledge topics", () => {
    expect(isKnowledgeGap("تكرار العميل لنفس الرسالة دون تفاعل — تم إيقاف الرد")).toBe(false);
    expect(isKnowledgeGap("مزود الذكاء الاصطناعي غير متاح")).toBe(false);
    expect(isKnowledgeGap("وصلت رسالة أحدث من العميل قبل الإرسال — سيُرد عليها بالسياق الكامل")).toBe(false);
    expect(topicsFromSignals([{ id: "d", hold_reason: "مزود الذكاء الاصطناعي غير متاح", question: "سؤال", fallback: null, itemName: null }], [])).toEqual([]);
  });
});

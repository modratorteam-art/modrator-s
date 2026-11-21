import { describe, it, expect } from "vitest";
import { buildKnowledgeIndex } from "./index";
import { runReview, reviewAction, reviewTopic, shouldReview, afterFailure, MAX_REVIEW_ATTEMPTS, type ReviewCase } from "./review";

const index = buildKnowledgeIndex([{ source_type: "shipping", source_id: "ship-sharm", title: "شرم الشيخ" }, { source_type: "guidance", source_id: "g1", title: "الشحن" }]);
const c = (o: Partial<ReviewCase> = {}): ReviewCase => ({ draftId: "d1", reason: "معلومات ناقصة: سعر الشحن", question: "شحن شرم الشيخ كام؟", itemName: null, answeredAfter: false, ...o });
const script = (...steps: unknown[]) => { let i = 0; const seen: unknown[] = []; return { seen, step: async (x: unknown) => { seen.push(x); return steps[i++]; } }; };
const fetchRow = async () => ({ region: "شرم الشيخ", price: 75 });

describe("held reply review (acceptance)", () => {
  it("1. info exists → resolved, no owner topic", async () => {
    const s = script({ needed_sources: [{ source_type: "shipping", source_id: "ship-sharm", fields: ["price"] }] }, { decision: "resolved", evidence: ["ship-sharm"], checked: ["ship-sharm"] });
    const r = await runReview(c(), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("resolved");
    expect(reviewAction(r.decision).openTopic).toBe(false);
  });
  it("2. real gap → needs_owner topic with diagnostic report", async () => {
    const s = script({ decision: "needs_owner", missing: "سعر الشحن لشرم الشيخ", owner_question: "الشحن لشرم الشيخ بكام؟", why: "مفيش سعر شحن مسجل" });
    const r = await runReview(c(), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("needs_owner");
    const t = reviewTopic(c(), r);
    expect(t.origin_ref).toBe("draft:d1");
    expect(t.question).toContain("سعر الشحن لشرم الشيخ");
    expect(t.question).toContain("الشحن لشرم الشيخ بكام؟");
  });
  it("3. customer clarification → needs_customer, no topic", async () => {
    const s = script({ decision: "needs_customer", why: "العميل لم يحدد المنتج" });
    const r = await runReview(c({ question: "هل يمكنني الشراء؟" }), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("needs_customer");
    expect(reviewAction(r.decision).openTopic).toBe(false);
  });
  it("4. resolved without a retrieved source is not trusted → uncertain", async () => {
    const s = script({ decision: "resolved", evidence: ["ship-sharm"] });
    const r = await runReview(c(), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("uncertain");
  });
  it("5. staff already answered → resolved by rules, AI never called", async () => {
    const s = script();
    const r = await runReview(c({ answeredAfter: true }), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("resolved");
    expect(r.by).toBe("rules");
    expect(s.seen).toHaveLength(0);
  });
  it("6. review failure retries up to the cap, then closes as uncertain", () => {
    expect(afterFailure(1)).toEqual({ status: "retry", decision: null });
    expect(afterFailure(MAX_REVIEW_ATTEMPTS)).toEqual({ status: "closed", decision: "uncertain" });
  });
  it("7. a draft is reviewed only once (idempotent claim)", () => {
    expect(shouldReview(null)).toBe(true);
    expect(shouldReview({ status: "closed", attempts: 1 })).toBe(false);
    expect(shouldReview({ status: "open", attempts: 1 })).toBe(false);
    expect(shouldReview({ status: "reviewing", attempts: 0 })).toBe(false);
    expect(shouldReview({ status: "retry", attempts: 1 })).toBe(true);
  });
  it("8. store isolation: ids from another store are never fetched", async () => {
    const fetched: string[] = [];
    const s = script({ needed_sources: [{ source_type: "shipping", source_id: "other-store-id" }] }, { decision: "resolved", evidence: ["other-store-id"] });
    const r = await runReview(c(), {}, index, { step: s.step, fetch: async (n) => { fetched.push(n.source_id); return {}; } });
    expect(fetched).toEqual([]);
    expect(r.decision).toBe("uncertain");
  });
  it("technical holds go to staff without AI", async () => {
    const s = script();
    const r = await runReview(c({ reason: "تكرار العميل لنفس الرسالة" }), {}, index, { step: s.step, fetch: fetchRow });
    expect(r.decision).toBe("needs_human");
    expect(s.seen).toHaveLength(0);
  });
});

import { describe, expect, it } from "vitest";
import { REPORT_SECTIONS, finalizeReport, mergeRetry, normalizeReport, recordFactsFrom, isDiagnosisObjection, objectionReview, requestsTestConversation } from "./report";
import { parseInquiryAnswer } from "./index";

const conv = (id: string, over: Record<string, unknown> = {}) => ({
  [`conversation_${id}`]: { available: true, rows: {
    conversation: { id, channel: "messenger", status: "needs_human", auto_reply_paused: true, pause_reason: "بطاقة الجملة طلبت تحويل", customers: { name: "عميل Messenger 3317" } },
    stop_state: { status: "needs_human", auto_reply_paused: true, pause_reason: "بطاقة الجملة طلبت تحويل" },
    messages_newest_first: [{ direction: "inbound", body: "عايز سعر شنطة باسوورد جملة", created_at: "2026-11-24T10:00:00Z" }],
    drafts: [{ body: "سعر الجملة 250 جنيه", status: "cancelled", hold_reason: "وصلت رسالة جديدة خلال 7 ثوان", created_at: "2026-11-24T10:00:03Z", sent_at: null }],
    ...over } },
});
const good = (txt: string) => ({ status: "available", origin: "inference", content: txt, evidence: ["سجل"] });
const full = Object.fromEntries(REPORT_SECTIONS.map((s) => [s.key, good(`محتوى تفصيلي لقسم ${s.title} من السجلات`)]));

describe("ten-section report", () => {
  it("1) full conversation: all ten sections present, in order, complete", () => {
    const r = normalizeReport({ sections: full }, recordFactsFrom(conv("c1"), "c1"));
    expect(r.sections.map((s) => s.key)).toEqual(REPORT_SECTIONS.map((s) => s.key));
    expect(r.complete).toBe(true);
  });
  it("2) missing customer name stays a section with an explicit state, never invented", () => {
    const f = conv("c2", { conversation: { id: "c2", channel: "whatsapp", customers: { name: null } } });
    const r = normalizeReport({ sections: full }, recordFactsFrom(f, "c2"));
    const c = r.sections.find((s) => s.key === "customer")!;
    expect(c.record).toContain("الاسم غير مسجل");
    expect(c.record).toContain("whatsapp");
  });
  it("3) generated then cancelled reply: draft text and cancel reason come from records verbatim", () => {
    const r = normalizeReport({ sections: {} }, recordFactsFrom(conv("c3"), "c3"));
    const a = r.sections.find((s) => s.key === "ai_response")!;
    expect(a.record).toBe("سعر الجملة 250 جنيه");
    expect(a.content).toContain("وصلت رسالة جديدة خلال 7 ثوان");
    expect(r.sections.find((s) => s.key === "last_question")!.record).toBe("عايز سعر شنطة باسوورد جملة");
  });
  it("4) stopped before any reply: ai_response section remains and is incomplete unless explained", () => {
    const f = conv("c4", { drafts: [] });
    const r = normalizeReport({ sections: { ai_response: { status: "not_recorded", reason: "لا توجد" } } }, recordFactsFrom(f, "c4"));
    expect(r.incomplete).toContain("ai_response");
    const ok = normalizeReport({ sections: { ai_response: { status: "not_recorded", reason: "النظام توقف قبل مرحلة كتابة الرد فلا توجد مسودة مسجلة" } } }, recordFactsFrom(f, "c4"));
    expect(ok.incomplete).not.toContain("ai_response");
  });
  it("5) handed over to a human: the recorded pause reason is shown", () => {
    const r = normalizeReport({ sections: {} }, recordFactsFrom(conv("c5"), "c5"));
    const h = r.sections.find((s) => s.key === "handover")!;
    expect(h.origin).toBe("record");
    expect(h.content).toContain("بطاقة الجملة طلبت تحويل");
  });
  it("6) several cards keep their full governing text unshortened", () => {
    const long = "«".concat("لو العميل طلب جملة حوّل لصاحب المتجر ".repeat(40), "»");
    const r = normalizeReport({ sections: { ...full, cards: { status: "available", origin: "record", content: "بطاقة الجملة + بطاقة الشحن", record: long } } });
    expect(r.sections.find((s) => s.key === "cards")!.record).toBe(long);
  });
  it("7) conflicting product data needs specific content, vague text is rejected", () => {
    const r = normalizeReport({ sections: { ...full, product: { status: "insufficient_evidence", reason: "لا توجد معلومات كافية" } } });
    expect(r.incomplete).toEqual(["product"]);
  });
  it("8) AI drops sections: they are retried, then shown as incomplete — never removed", () => {
    const first = normalizeReport({ sections: { summary: good("العميل سأل عن الجملة ثم توقف الرد") } });
    expect(first.sections).toHaveLength(10);
    const merged = mergeRetry(first, { sections: { fix: { status: "available", origin: "suggestion", content: "عدّل بطاقة الجملة في مصادر التوجيه وضع نص السعر" } } });
    expect(merged.retried).toBe(true);
    expect(merged.sections).toHaveLength(10);
    expect(merged.sections.find((s) => s.key === "fix")!.valid).toBe(true);
    expect(merged.complete).toBe(false);
    expect(merged.sections.find((s) => s.key === "pipeline")!.reason).toContain("بعد إعادة المحاولة");
  });
  it("a finalized incomplete report stays incomplete after reload", () => {
    const fin = finalizeReport({ ...normalizeReport({ sections: {} }), retried: true });
    const back = parseInquiryAnswer({ markdown_text: "x", diagnosis: { report: JSON.parse(JSON.stringify(fin)) } }).diagnosis!.report!;
    expect(back.complete).toBe(false);
    expect(back.incomplete).toEqual(fin.incomplete);
  });
  it("never takes facts from another conversation", () => {
    const f = recordFactsFrom(conv("other"), "c9");
    expect(f.customer_name).toBeNull();
    expect(f.last_inbound).toBeNull();
  });
  it("recorded cancellation overrides an invented quantity explanation even with a newer draft", () => {
    const f = recordFactsFrom(conv("cancel", { drafts: [
      { body: "مسودة جديدة", status: "pending", hold_reason: null },
      { body: "السعر 250", status: "cancelled", hold_reason: "stale auto reply cancelled: newer inbound", created_at: "2026-11-24T10:00:03Z" },
    ] }), "cancel");
    const r = normalizeReport({ sections: { ai_response: good("البوت كان محتاج يعرف الكمية"), handover: good("الكمية ناقصة فالبوت وقف") } }, f);
    expect(f.cancellations).toHaveLength(1);
    expect(r.sections.find((s) => s.key === "ai_response")?.content).toContain("newer inbound");
    expect(r.sections.find((s) => s.key === "ai_response")?.content).not.toContain("الكمية");
    expect(r.sections.find((s) => s.key === "handover")?.content).toContain("بطاقة الجملة طلبت تحويل");
    expect(r.sections.find((s) => s.key === "handover")?.content).not.toContain("الكمية");
  });
  it.each(["مش هو ده اللي حصل", "أنت غلطان", "تحليلك غلط"])("objection %s resets the diagnosis to chronological raw records", (question) => {
    expect(isDiagnosisObjection(question)).toBe(true);
    const facts = recordFactsFrom(conv("review", { timeline_oldest_first: [
      { at: "2026-11-24T10:00:00Z", seconds_after_previous: null, kind: "customer_message", text: "سعر الجملة؟" },
      { at: "2026-11-24T10:00:07Z", seconds_after_previous: 7, kind: "engine_event", error: "stale auto reply cancelled" },
    ] }), "review");
    const review = objectionReview(facts);
    expect(review).toContain("> سعر الجملة؟");
    expect(review).not.toContain("2026");
    expect(review).not.toContain("stale");
    expect(review).toContain("عميل Messenger 3317");
    expect(review).not.toContain("الكمية");
  });
  it("test conversations require an explicit owner request", () => {
    expect(requestsTestConversation("ليه مردتش على العميل ده؟")).toBe(false);
    expect(requestsTestConversation("افحص محادثة تجريبية")).toBe(true);
    expect(requestsTestConversation("ده مش محادثة تجريبية")).toBe(false);
    expect(isDiagnosisObjection("يعني إيه سعر الجملة؟")).toBe(false);
  });
  it("handoff decision quotes the literal stop instruction and proposes continuing, not changing price", () => {
    const facts = recordFactsFrom(conv("handoff", { timeline_oldest_first: [{ at: "2026-11-24T10:00:10Z", seconds_after_previous: 7, kind: "guidance_decision", decision: { action: "handoff", reason: "بطاقة الجملة: يجب إنهاء المحادثة للتدخل البشري" }, cards: [{ id: "stop-card", title: "الجملة", text: "السعر 250 جنيه. يجب إنهاء المحادثة للتدخل البشري" }] }] }), "handoff");
    const report = normalizeReport({ sections: { fix: good("عدل بطاقة السعر إلى 300 جنيه") } }, facts);
    expect(facts.handoff_cards).toEqual([{ id: "stop-card", title: "الجملة", quote: "يجب إنهاء المحادثة للتدخل البشري" }]);
    expect(report.sections.find((section) => section.key === "handover")?.content).toContain("يجب إنهاء المحادثة للتدخل البشري");
    expect(report.sections.find((section) => section.key === "fix")?.origin).toBe("suggestion");
    expect(report.sections.find((section) => section.key === "fix")?.content).not.toContain("300 جنيه");
  });
  it("engine cancellation evidence stays authoritative when the draft reason is missing", () => {
    const facts = recordFactsFrom(conv("event", { drafts: [], timeline_oldest_first: [{ at: "2026-11-24T10:00:07Z", kind: "engine_event", seconds_after_previous: 7, error: "stale auto reply cancelled", status: "skipped" }] }), "event");
    expect(facts.cancellations).toEqual(["2026-11-24T10:00:07Z: الرد اتلغى لرسالة أحدث من العميل — السبب المسجل بالحرف: «stale auto reply cancelled»"]);
  });
  it("reopening a saved complete report preserves the literal draft and recorded cause", () => {
    const initial = normalizeReport({ sections: full }, recordFactsFrom(conv("saved"), "saved"));
    const loaded = parseInquiryAnswer({ markdown_text: "تشخيص", diagnosis: { report: JSON.parse(JSON.stringify(initial)) } }).diagnosis?.report;
    expect(loaded?.complete).toBe(true);
    expect(loaded?.sections.find((section) => section.key === "ai_response")?.record).toBe("سعر الجملة 250 جنيه");
    expect(loaded?.sections.find((section) => section.key === "handover")?.content).toContain("بطاقة الجملة طلبت تحويل");
  });
});

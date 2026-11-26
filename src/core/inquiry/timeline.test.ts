import { describe, expect, it } from "vitest";
import { buildTimeline, draftFate, stopExplanation } from "./timeline";

const base = { decisions: [], events: [], cards: [] };
describe("assistant timeline", () => {
  it("orders events and gives seconds since previous", () => {
    const t = buildTimeline({ ...base,
      messages: [{ direction: "inbound", body: "بكام", created_at: "2026-01-01T12:18:31Z" }, { direction: "inbound", body: "جملة", created_at: "2026-01-01T12:18:38Z" }],
      drafts: [{ body: "السعر 100", status: "cancelled", hold_reason: null, created_at: "2026-01-01T12:18:33Z", sent_at: null }] });
    expect(t.map((e) => e.kind)).toEqual(["customer_message", "reply_draft", "customer_message"]);
    expect(t.map((e) => e.seconds_after_previous)).toEqual([null, 2, 5]);
  });
  it("explains a draft cancelled by a newer customer message", () => {
    const msgs = [{ direction: "inbound", body: "x", created_at: "2026-01-01T12:18:40Z" }];
    expect(draftFate({ body: "", status: "cancelled", hold_reason: "وصلت رسالة أحدث من العميل قبل الإرسال", created_at: "2026-01-01T12:18:33Z", sent_at: null }, msgs)).toContain("بعده بـ 7 ثانية");
  });
  it("a later message never turns a manual cancellation into a stale cancellation", () => {
    const fate = draftFate({ body: "", status: "cancelled", hold_reason: "ألغاه صاحب المتجر", created_at: "2026-01-01T12:18:33Z", sent_at: null }, [{ direction: "inbound", body: "جملة", created_at: "2026-01-01T12:18:40Z" }]);
    expect(fate).toContain("ألغاه صاحب المتجر");
    expect(fate).not.toContain("superseded_by_newer_message");
  });
  it("uses the earliest newer inbound rather than newest-first input order", () => {
    const fate = draftFate({ body: "", status: "superseded", hold_reason: null, created_at: "2026-01-01T12:18:33Z", sent_at: null }, [
      { direction: "inbound", body: "الأخيرة", created_at: "2026-01-01T12:19:40Z" },
      { direction: "inbound", body: "الجديدة", created_at: "2026-01-01T12:18:40Z" },
    ]);
    expect(fate).toContain("بعده بـ 7 ثانية");
  });
  it("inlines card title and text in guidance decisions", () => {
    const t = buildTimeline({ ...base, messages: [], drafts: [],
      decisions: [{ card_ids: ["c1"], decision: { action: "handoff" }, created_at: "2026-01-01T12:00:00Z" }],
      cards: [{ id: "c1", title: "طلب جملة", text: "إنهاء المحادثة للتدخل البشري" }] });
    expect(t[0]?.["cards"]).toEqual([{ id: "c1", title: "طلب جملة", text: "إنهاء المحادثة للتدخل البشري" }]);
  });
  it("names the stop reason", () => {
    expect(stopExplanation({ status: "needs_human", auto_reply_paused: true, pause_reason: "followup_timeout" })).toContain("followup_timeout");
    expect(stopExplanation({ status: "open", auto_reply_paused: false, pause_reason: null })).toBe("الرد الآلي شغال");
  });
});

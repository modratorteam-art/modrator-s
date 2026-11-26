import { describe, expect, it } from "vitest";
import { normalizeReport, reportAsMessage, recordFactsFrom } from "./report";

const card = "للعميل الراغب في الشراء بالجملة الحد الأدنى 12 قطعة. يجب أن يتم إنهاء المحادثة للتدخل البشري لاستكمال الطلب.";
const timeline = [
  { at: "2026-11-24T02:02:04Z", seconds_after_previous: null, kind: "customer_message", text: "سلام عليكم\nبكام من فضلك" },
  { at: "2026-11-24T02:02:30Z", seconds_after_previous: 26, kind: "engine_event", event: "timeout", status: "processed", error: null },
  { at: "2026-11-24T12:18:38Z", seconds_after_previous: 1, kind: "customer_message", text: "انا تاجر شنط" },
  { at: "2026-11-24T12:18:59Z", seconds_after_previous: 21, kind: "guidance_decision", decision: { action: "handoff", reason: "إجراء غير مسجل أو غير مصرح به" }, cards: [{ id: "c", title: "الشراء بالجملة لشنطة باسوورد", text: card }] },
  { at: "2026-11-24T12:19:00Z", seconds_after_previous: 1, kind: "reply_draft", status: "cancelled", hold_reason: "وصلت رسالة أحدث من العميل قبل الإرسال", fate: "", text: "سعر الجملة 120 جنيه" },
];
const focused = { conversation_x: { available: true, rows: {
  conversation: { id: "x", channel: "messenger", status: "needs_human", auto_reply_paused: true, customers: { name: "أحمد" } },
  stop_state: { status: "needs_human", auto_reply_paused: true, pause_reason: null },
  messages_newest_first: [{ direction: "inbound", body: "انا تاجر شنط", created_at: "2026-11-24T12:18:38Z" }],
  drafts: [], timeline_oldest_first: timeline,
  intent: [{ message_intent: "ask_price", needs: [] }],
} } };
const facts = recordFactsFrom(focused, "x");
const msg = reportAsMessage(normalizeReport({ sections: {} }, facts), "ليه مردش", facts);

describe("owner diagnosis story", () => {
  it("names the card sentence that stopped the reply", () => expect(msg).toContain("يجب أن يتم إنهاء المحادثة للتدخل البشري لاستكمال الطلب."));
  it("explains the cancelled reply in plain words", () => expect(msg).toContain("اتلغى قبل ما يوصل للعميل"));
  it("never shows raw system words, times or status codes", () => {
    for (const bad of ["processed", "handoff", "timeout", "حدث مسجل", "12:18", "2026", "needs_human", "القسم ناقص"]) expect(msg).not.toContain(bad);
  });
  it("puts the customer's words in their own block", () => expect(msg).toContain("> انا تاجر شنط"));
  it("gives concrete fix steps for that card", () => expect(msg).toContain("الخطوة الأولى: افتح صفحة بطاقات التوجيه وادخل على بطاقة الشراء بالجملة لشنطة باسوورد."));
});

describe("follow-up answers about a conversation", () => {
  it("drop times, stars and quote marks but keep paragraphs apart", async () => {
    const { cleanFollowup } = await import("./report");
    expect(cleanFollowup("**بص** الساعة 12:18 العميل قال «جمله»\n- البطاقة وقفته")).toBe("بص العميل قال جمله\n\nالبطاقة وقفته");
  });
});

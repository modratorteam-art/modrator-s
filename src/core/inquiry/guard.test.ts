import { describe, expect, it } from "vitest";
import { EVASION_REPLACEMENT, guardInquiryMarkdown, hasEvasion, missingSections, needsFiveSections, scrubEvasion } from "./guard";
import { buildTimeline } from "./timeline";

const FULL = "**العميل:** أحمد علي — ماسنجر\n\n**إيه اللي حصل بالترتيب:** ...\n\n**البوت فهم العميل إزاي:** ...\n\n**البوت استند على إيه:** ...\n\n**تعدّل إيه في النظام:** ...";

describe("anti-evasion guard", () => {
  it.each(["كلم العميل وقوله", "تواصل معاه بنفسك", "رد عليه يدوي", "رد عليه بشكل شخصي", "ابعتله بنفسك", "تحب أساعدك في كتابة الرد للعميل؟", "تحتاج ترجع ترد على العميل بشكل شخصي"])("detects «%s»", (p) => {
    expect(hasEvasion(p)).toBe(true);
  });
  it("removes the evasive sentence and replaces it with a system fix", () => {
    const r = scrubEvasion("البطاقة «تحويل» وقفت البوت. تحب أساعدك في كتابة الرد للعميل؟");
    expect(r.removed).toBe(1);
    expect(r.text).not.toContain("أساعدك");
    expect(r.text).toContain("البطاقة «تحويل» وقفت البوت.");
    expect(r.text).toContain(EVASION_REPLACEMENT);
  });
  it("leaves clean answers untouched", () => {
    expect(scrubEvasion("عدّل بطاقة الشحن").text).toBe("عدّل بطاقة الشحن");
  });
});

describe("five-section structure", () => {
  it("accepts a complete diagnosis", () => {
    expect(missingSections(FULL)).toEqual([]);
  });
  it("adds missing sections as not recorded on a diagnosis", () => {
    const r = guardInquiryMarkdown("**العميل:** أحمد", { requireSections: true });
    expect(r.sectionsAdded).toHaveLength(4);
    expect(missingSections(r.text)).toEqual([]);
  });
  it("does not force the report on an educational answer", () => {
    expect(needsFiveSections({ inquiryType: "educational", hasFocusedConversation: true, ambiguous: false, priorAssistantTurns: [] })).toBe(false);
    expect(guardInquiryMarkdown("يعني البطاقة دي بتحول لبشري.", { requireSections: false }).text).toBe("يعني البطاقة دي بتحول لبشري.");
  });
  it("requires it on the first bot_reply diagnosis only", () => {
    expect(needsFiveSections({ inquiryType: "bot_reply", hasFocusedConversation: true, ambiguous: false, priorAssistantTurns: [] })).toBe(true);
    expect(needsFiveSections({ inquiryType: "bot_reply", hasFocusedConversation: true, ambiguous: false, priorAssistantTurns: [FULL] })).toBe(false);
  });
  it("never forces a diagnosis when the customer is ambiguous", () => {
    expect(needsFiveSections({ inquiryType: "bot_reply", hasFocusedConversation: true, ambiguous: true, priorAssistantTurns: [] })).toBe(false);
  });
});

describe("timeline seconds", () => {
  it("records seconds between events", () => {
    const t = buildTimeline({ messages: [{ direction: "inbound", body: "a", created_at: "2026-01-01T10:00:00Z" }, { direction: "inbound", body: "b", created_at: "2026-01-01T10:00:07Z" }], drafts: [], decisions: [], events: [], cards: [] }) as { seconds_after_previous?: number | null }[];
    expect(t[1]?.seconds_after_previous).toBe(7);
  });
});

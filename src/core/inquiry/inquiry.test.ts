import { describe, expect, it } from "vitest";
import { compactJson, parseInquiryAnswer, suggestedItemIds, threadTitle } from "./index";

describe("parseInquiryAnswer", () => {
  it("keeps the markdown and a complete suggested card", () => {
    const r = parseInquiryAnswer({ markdown_text: "## السبب", diagnosis: { inquiry_type: "bot_reply", root_cause: "لا توجد بطاقة شحن", source_found: null, suggested_card: { title: "سعر الشحن", response: "الشحن 50 جنيه", dont_text: "لا تعد بموعد", applies_to: "all" } } });
    expect(r.markdown).toBe("## السبب");
    expect(r.diagnosis?.inquiry_type).toBe("bot_reply");
    expect(r.diagnosis?.suggested_card).toEqual({ title: "سعر الشحن", response: "الشحن 50 جنيه", dont_text: "لا تعد بموعد", applies_to: "all" });
  });
  it("drops a suggested card without a title or response", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { root_cause: "y", suggested_card: { title: "", response: "z" } } });
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
  it("falls back to plain text when the model returns no JSON", () => {
    expect(parseInquiryAnswer(null, "نص عادي")).toEqual({ markdown: "نص عادي", diagnosis: null });
  });
  it("rejects unknown inquiry types", () => {
    expect(parseInquiryAnswer({ markdown_text: "x", diagnosis: { inquiry_type: "delete_everything", root_cause: "r" } }).diagnosis?.inquiry_type).toBeNull();
  });
});

describe("helpers", () => {
  it("maps applies_to names onto item ids, and 'all' onto none", () => {
    const items = [{ id: "a", name: "شنطة" }, { id: "b", name: "حزام" }];
    expect(suggestedItemIds("شنطة، حزام", items)).toEqual(["a", "b"]);
    expect(suggestedItemIds("all", items)).toEqual([]);
  });
  it("titles a thread from the first question", () => {
    expect(threadTitle("", true)).toBe("استفسار بصورة");
    expect(threadTitle("x".repeat(80), false)).toHaveLength(58);
  });
  it("bounds the context size", () => {
    expect(compactJson({ a: "x".repeat(1000) }, 100_000, 10)).toBe(JSON.stringify({ a: `${"x".repeat(10)}…` }));
    expect(compactJson({ a: "x".repeat(5000) }, 200, 5000).length).toBeLessThan(260);
  });
});

import { describe, expect, it } from "vitest";
import { compactJson, explainStages, isGenericAdvice, parseInquiryAnswer, suggestedItemIds, threadTitle } from "./index";

describe("parseInquiryAnswer", () => {
  it("keeps the markdown and a complete suggested card", () => {
    const r = parseInquiryAnswer({ markdown_text: "## السبب", diagnosis: { inquiry_type: "bot_reply", root_cause: "لا توجد بطاقة شحن", source_found: null, suggested_card: { title: "سعر الشحن", response: "الشحن 50 جنيه", dont_text: "لا تعد بموعد", applies_to: "all" } } });
    expect(r.markdown).toBe("## السبب");
    expect(r.diagnosis?.inquiry_type).toBe("bot_reply");
    expect(r.diagnosis?.suggested_card).toEqual({ title: "سعر الشحن", response: "الشحن 50 جنيه", dont_text: "لا تعد بموعد", applies_to: "all", situation: null, conditions: null });
  });
  it("drops a suggested card without a title or response", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { root_cause: "y", suggested_card: { title: "", response: "z" } } });
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
  it("falls back to plain text when the model returns no JSON", () => {
    expect(parseInquiryAnswer(null, "نص عادي")).toEqual({ markdown: "نص عادي", diagnosis: null });
  });
  it("treats a literal \"null\" string as missing", () => {
    expect(parseInquiryAnswer({ markdown_text: "x", diagnosis: { root_cause: "r", source_found: "null" } }).diagnosis?.source_found).toBeNull();
  });
  it("rejects unknown inquiry types", () => {
    expect(parseInquiryAnswer({ markdown_text: "x", diagnosis: { inquiry_type: "delete_everything", root_cause: "r" } }).diagnosis?.inquiry_type).toBeNull();
  });
  it("prioritizes correcting product data over editing a card or creating one", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: {
      fix_kind: "new_card",
      item_updates: [{ item_id: "item-1", item_name: "شنطة", what: "السعر", current: "200", suggested: "220" }],
      card_edits: [{ card_id: "card-1", card_title: "السعر", new_title: null, new_response: "السعر 220", new_dont_text: null }],
      suggested_card: { title: "السعر", response: "السعر 220", applies_to: "شنطة" },
    } });
    expect(r.diagnosis?.fix_kind).toBe("update_item");
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
  it("prioritizes editing an existing card over creating a new card", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: {
      fix_kind: "new_card",
      card_edits: [{ card_id: "card-1", card_title: "التوصيل", new_title: null, new_response: "التوصيل 3 أيام", new_dont_text: null }],
      suggested_card: { title: "التوصيل", response: "التوصيل 3 أيام", applies_to: "all" },
    } });
    expect(r.diagnosis?.fix_kind).toBe("edit_card");
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
});

describe("helpers", () => {
  it("maps applies_to names onto item ids, and 'all' onto none", () => {
    const items = [{ id: "a", name: "شنطة" }, { id: "b", name: "حزام" }];
    expect(suggestedItemIds("شنطة، حزام", items)).toEqual(["a", "b"]);
    expect(suggestedItemIds("all", items)).toEqual([]);
    expect(suggestedItemIds("كل المنتجات", items)).toEqual([]);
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

describe("surgical diagnosis rules", () => {
  it("drops a generic-advice root cause but keeps a quoted, specific one", () => {
    const g = parseInquiryAnswer({ markdown_text: "x", diagnosis: { root_cause: "يجب تحسين الردود مستقبلاً", checked: ["a"] } });
    expect(g.diagnosis?.root_cause).toBeNull();
    const s = parseInquiryAnswer({ markdown_text: "x", diagnosis: { root_cause: "بطاقة «الشحن» تقول «الشحن مجاني» والصحيح 50 جنيه" } });
    expect(s.diagnosis?.root_cause).toContain("«الشحن مجاني»");
    expect(isGenericAdvice("وجه فريق عملك")).toBe(true);
  });
  it("keeps the priority ladder: item data beats card edit beats new card", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { fix_kind: "new_card",
      item_updates: [{ item_id: "i1", item_name: "تيشيرت", what: "السعر", suggested: "200" }],
      card_edits: [{ card_id: "c1", new_response: "نص" }], suggested_card: { title: "t", response: "r" } } });
    expect(r.diagnosis?.fix_kind).toBe("update_item");
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
  it("tells an AI hold from a system hold and a delivery failure", () => {
    const dec = (action: string, has_reply: boolean) => ({ data_status: { two_stage: { raw_ai: { action, reason: "r", has_reply } } }, decision: { action: "ask_info" } });
    expect(explainStages(dec("ask_info", false), { mode: "held" }).hold_origin).toBe("ai");
    expect(explainStages(dec("reply", true), { mode: "held", hold_reason: "تكرار" }).hold_origin).toBe("system");
    expect(explainStages(dec("reply", true), { mode: "auto" }, [{ status: "failed", last_error: "2018300" }]).hold_origin).toBe("delivery");
    expect(explainStages({ data_status: {}, decision: {} }, { mode: "held" }).hold_origin).toBe("unknown");
    expect(explainStages(dec("reply", true), { mode: "auto" }).hold_origin).toBe("none");
  });
});

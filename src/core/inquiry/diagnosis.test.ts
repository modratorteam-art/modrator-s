import { describe, expect, it } from "vitest";
import { explainStages, knownIdsFrom, parseInquiryAnswer, storeSourcesFrom, traceSources } from "./index";

// Two different stores/products so the rules are not tied to one scenario.
const shop = storeSourcesFrom({
  cards: { available: true, rows: [{ id: "c-ship", title: "الشحن", status: "active" }, { id: "c-price", title: "السعر", status: "archived" }] },
  items: { available: true, rows: [{ id: "i-bag", name: "شنطة جلد", status: "active" }] },
  variants: { available: true, rows: [{ id: "v-red", name: "أحمر", status: "active" }] },
  knowledge: { available: true, rows: [{ id: "k-ret", title: "الاسترجاع", kind: "policy", active: true }, { id: "k-off", title: "خصم 10%", kind: "offer", active: false }] },
});
const clinic = storeSourcesFrom({ cards: { available: true, rows: [{ id: "c-book", title: "الحجز", status: "active" }] }, items: { available: true, rows: [{ id: "i-clean", name: "تنظيف أسنان", status: "active" }] } });
const known = knownIdsFrom(shop);
const twoStage = (ts: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ data_status: { two_stage: ts, ...extra }, decision: { action: "reply" }, card_ids: [] as string[] });

describe("context building", () => {
  it("lists every real source with its kind and status", () => {
    expect(shop.map((s) => `${s.kind}:${s.id}:${s.status}`)).toEqual(["card:c-ship:active", "card:c-price:archived", "item:i-bag:active", "variant:v-red:active", "policy:k-ret:active", "offer:k-off:inactive"]);
    expect(storeSourcesFrom({ cards: { available: false } })).toEqual([]);
  });
});

describe("source evidence ladder", () => {
  it("4) a card that exists in the store but never reached the AI", () => {
    const t = traceSources(twoStage({ raw_ai: { action: "reply", has_reply: true }, ai_input: { source_ids: ["item:i-bag"], card_ids: [] } }), [], shop);
    const ship = t.entries.find((e) => e.id === "c-ship")!;
    expect(ship.exists_in_store).toBe(true);
    expect(ship.reached_ai).toBe("no");
    expect(ship.level).toBe("exists_only");
  });
  it("5) a card that reached the AI with no proof it was used", () => {
    const t = traceSources(twoStage({ raw_ai: { action: "reply", has_reply: true }, ai_input: { source_ids: [], card_ids: ["guidance:c-ship"] }, cited: [], citation_basis: "none" }), [], shop);
    const ship = t.entries.find((e) => e.id === "c-ship")!;
    expect(ship.level).toBe("reached_ai");
    expect(ship.cited).toBe("no");
  });
  it("marks a source as used only when the AI cited it", () => {
    const t = traceSources(twoStage({ ai_input: { source_ids: [], card_ids: ["c-book"] }, cited: ["guidance:c-book"], citation_basis: "ai_cited" }), [], clinic);
    expect(t.entries.find((e) => e.id === "c-book")!.level).toBe("cited");
  });
  it("retrieved but not handed to the AI stays 'retrieved'", () => {
    const t = traceSources(twoStage({ plan: { data_requests: [{ entity_id: "i-clean" }] }, retrieved: [{ entity_id: "i-clean", status: "success" }], ai_input: { source_ids: [], card_ids: [] } }), [], clinic);
    expect(t.entries.find((e) => e.id === "i-clean")!.level).toBe("retrieved");
  });
});

describe("stages: AI decision vs system rule vs delivery", () => {
  it("7) a system rule stops a reply the AI wrote", () => {
    const s = explainStages(twoStage({ raw_ai: { action: "reply", reason: "عنده رد", has_reply: true } }), { mode: "held", hold_reason: "تكرار نفس السؤال" }, [], shop);
    expect(s.hold_origin).toBe("system");
    expect(s.system_rule).toBe("تكرار نفس السؤال");
    expect(s.raw_ai).toEqual({ action: "reply", reason: "عنده رد", has_reply: true });
  });
  it("a gate before the AI is reported as a system stop, not an AI choice", () => {
    const s = explainStages(twoStage({ ai_called: false, pre_ai_gate: { mode: "held", reason: "الرد الآلي متوقف" } }), { mode: "held" });
    expect(s.hold_origin).toBe("system");
    expect(s.system_rule).toContain("الرد الآلي متوقف");
  });
  it("8) a channel rejection is a delivery failure with its error", () => {
    const s = explainStages(twoStage({ raw_ai: { action: "reply", has_reply: true } }), { mode: "auto", status: "approved" }, [{ status: "exhausted", last_error: "(#10) outside 24h window", attempts: 3 }]);
    expect(s.hold_origin).toBe("delivery");
    expect(s.delivery).toEqual([{ status: "exhausted", error: "(#10) outside 24h window", attempts: 3 }]);
  });
  it("9) an unlogged hold is 'unknown', never guessed", () => {
    const s = explainStages({ data_status: {}, decision: {} }, { mode: "held" });
    expect(s.hold_origin).toBe("unknown");
    expect(s.raw_ai).toBe("غير مسجل لهذا الرد");
    expect(s.cited).toBe("الاستشهاد غير مسجل لهذا الرد");
  });
});

describe("diagnosis → fix proposal", () => {
  it("1) missing guidance with the data present → new card only when no fitting card exists", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "missing_guidance", confidence: "confirmed", root_cause: "مفيش بطاقة بتقول نعمل إيه لو العميل طلب تغليف هدية", fix_kind: "new_card",
      suggested_card: { title: "تغليف هدية", response: "التغليف متاح بـ 20 جنيه", dont_text: "متوعدش بموعد", applies_to: "شنطة جلد", situation: "العميل يطلب تغليف", conditions: "لطلبات الشنط" } } }, "", known);
    expect(r.diagnosis?.fix_kind).toBe("new_card");
    expect(r.diagnosis?.suggested_card?.title).toBe("تغليف هدية");
  });
  it("2+10) guidance not applied → edit the existing (even archived) card, not a duplicate", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "guidance_not_applied", confidence: "likely", fix_kind: "new_card",
      related_sources: [{ id: "c-price", title: "السعر", kind: "card", state: "reached_ai", quote: "السعر 200" }],
      suggested_card: { title: "السعر", response: "السعر 220 جنيه", applies_to: "all" } } }, "", known);
    expect(r.diagnosis?.fix_kind).toBe("edit_card");
    expect(r.diagnosis?.card_edits[0]?.card_id).toBe("c-price");
    expect(r.diagnosis?.suggested_card).toBeNull();
  });
  it("3) conflict keeps both sources with their quoted texts", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "source_conflict", confidence: "confirmed", root_cause: "«الشحن مجاني» ضد «الشحن 50»",
      related_sources: [{ id: "c-ship", title: "الشحن", kind: "card", state: "reached_ai", quote: "الشحن مجاني" }, { id: "k-ret", title: "الاسترجاع", kind: "policy", state: "reached_ai", quote: "الشحن 50" }] } }, "", known);
    expect(r.diagnosis?.related_sources.map((s) => [s.id, s.quote])).toEqual([["c-ship", "الشحن مجاني"], ["k-ret", "الشحن 50"]]);
  });
  it("6+11) missing product data → fix the item data first", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "missing_data", confidence: "confirmed", fix_kind: "edit_card",
      item_updates: [{ item_id: "i-bag", item_name: "شنطة جلد", what: "المقاس", current: null, suggested: "30×40 سم", reason: "العميل سأل والمقاس فاضي" }],
      card_edits: [{ card_id: "c-ship", new_response: "x" }] } }, "", known);
    expect(r.diagnosis?.fix_kind).toBe("update_item");
    expect(r.diagnosis?.item_updates[0]).toMatchObject({ item_id: "i-bag", current: null, suggested: "30×40 سم" });
  });
  it("9) insufficient logs → partial diagnosis, no proposal", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "insufficient_logs", confidence: "unproven", logging_gaps: ["قرار الذكاء الاصطناعي الأصلي مش مسجل"],
      suggested_card: { title: "t", response: "r" }, card_edits: [{ card_id: "c-ship", new_response: "y" }] } }, "", known);
    expect(r.diagnosis?.fix_kind).toBe("none");
    expect(r.diagnosis?.card_edits).toEqual([]);
    expect(r.diagnosis?.suggested_card).toBeNull();
    expect(r.diagnosis?.logging_gaps).toEqual(["قرار الذكاء الاصطناعي الأصلي مش مسجل"]);
  });
  it("12) invented ids from another store are dropped", () => {
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { problem_type: "guidance_not_applied", confidence: "confirmed",
      card_edits: [{ card_id: "c-book", new_response: "y" }], item_updates: [{ item_id: "i-clean", item_name: "تنظيف", what: "السعر", suggested: "300" }],
      related_sources: [{ id: "c-book", title: "الحجز", kind: "card", state: "cited" }] } }, "", known);
    expect(r.diagnosis?.card_edits).toEqual([]);
    expect(r.diagnosis?.item_updates[0]?.item_id).toBeNull();
    expect(r.diagnosis?.related_sources[0]?.id).toBeNull();
  });
  it("13) a proposal is returned for review only — parsing never changes the store list", () => {
    const before = JSON.stringify(shop);
    const r = parseInquiryAnswer({ markdown_text: "x", diagnosis: { confidence: "confirmed", card_edits: [{ card_id: "c-ship", new_response: "الشحن 50 جنيه" }] } }, "", known);
    expect(r.diagnosis?.card_edits[0]?.new_response).toBe("الشحن 50 جنيه");
    expect(JSON.stringify(shop)).toBe(before);
  });
});

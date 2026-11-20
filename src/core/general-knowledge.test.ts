import { describe, expect, it } from "vitest";
import { selectGeneralSources, decideReply, type GeneralEntry, type Source } from "./response";

const e = (o: Partial<GeneralEntry>): GeneralEntry => ({ id: "1", workspace_id: "w1", system: "ecommerce", kind: "policy", title: "الاسترجاع", body: "خلال 14 يوم", keywords: [], active: true, ...o });
const ctx = { workspaceId: "w1", system: "ecommerce", hasItem: false, message: "عايز أرجع المنتج" };

describe("general knowledge selection", () => {
  it("uses active entries when no item is linked", () => {
    const r = selectGeneralSources([e({}), e({ id: "2", kind: "faq", title: "الدفع", body: "كاش" })], ctx);
    expect(r.map((s) => s.id)).toEqual(["general-policy:1", "general-faq:2"]);
  });
  it("isolates workspaces and systems", () => {
    const r = selectGeneralSources([e({ workspace_id: "w2" }), e({ id: "2", system: "services" })], ctx);
    expect(r).toEqual([]);
  });
  it("skips inactive and empty entries", () => {
    expect(selectGeneralSources([e({ active: false }), e({ id: "2", body: "  " })], ctx)).toEqual([]);
  });
  it("with an item: keeps keyword-less entries and matching keywords only", () => {
    const r = selectGeneralSources([e({}), e({ id: "2", title: "الشحن", keywords: ["شحن"] }), e({ id: "3", title: "الإرجاع", keywords: ["ارجاع", "أرجع"] })], { ...ctx, hasItem: true, itemName: "حذاء" });
    expect(r.map((s) => s.id)).toEqual(["general-policy:1", "general-policy:3"]);
  });
  it("item-specific entry overrides a conflicting general one", () => {
    const item: Source[] = [{ id: "policy:x", kind: "policy", title: "الاسترجاع", body: "لا يوجد استرجاع" }];
    expect(selectGeneralSources([e({})], { ...ctx, hasItem: true, itemSources: item })).toEqual([]);
  });
  it("without any approved info the engine only asks a clarifying question (no invented policy)", () => {
    const d = decideReply({ systemAutoReply: true, conversationPaused: false, providerAvailable: true, sources: selectGeneralSources([], ctx), intent: { primary_intent: "return", confidence: 0.9, state: "likely", missing_info: [], conflicts: [] } });
    expect(d.clarify).toBe(true);
  });
  it("general info alone allows a reply when no item is linked", () => {
    const d = decideReply({ systemAutoReply: false, conversationPaused: false, providerAvailable: true, sources: selectGeneralSources([e({})], ctx), intent: { primary_intent: "return", confidence: 0.9, state: "likely", missing_info: [], conflicts: [] } });
    expect(d).toMatchObject({ generate: true, mode: "review" });
  });
});

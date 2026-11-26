import { describe, expect, it } from "vitest";
import { canSave, choosePath, detectConflicts, findDuplicateSituation, resolveGeneralIntent, selectCards, validateDecision, type GuidanceCard } from "./index";

const card = (p: Partial<GuidanceCard>): GuidanceCard => ({ id: "x", title: "موقف", item_ids: [], description: "", dont_text: "", resolve_text: null, ...p });

describe("guidance acceptance", () => {
  it("1 greeting needs no data queries", () => expect(choosePath({ intent: "greeting", needs: ["none"], dataAlreadyLoaded: false }).path).toBe("no_data"));
  it("2 order question fetches order status", () => expect(choosePath({ intent: "order_status", needs: ["operation_status"], dataAlreadyLoaded: false }).path).toBe("analyze_fetch_compose"));
  it("3 compatible cards are combined", () => {
    const r = selectCards([card({ id: "a", description: "اعتذر" }), card({ id: "b", description: "اعرض خصم" })], null);
    expect(r.cards.map((c) => c.id)).toEqual(["a", "b"]);
  });
  it("4 confirmed conflict blocks saving", () => {
    const c = detectConflicts(card({ id: "n", description: "اعرض خصم" }), [card({ id: "o", dont_text: "اعرض خصم" })]);
    expect(c[0]?.level).toBe("confirmed"); expect(canSave(c)).toBe(false);
  });
  it("5 resolved conflict is only a warning", () => {
    const c = detectConflicts(card({ id: "n", description: "اعرض خصم", resolve_text: "الخصم للعملاء الجدد فقط" }), [card({ id: "o", dont_text: "اعرض خصم" })]);
    expect(c[0]?.level).toBe("possible"); expect(canSave(c)).toBe(true);
  });
  it("6 specific card overrides contradicting general card", () => {
    const r = selectCards([card({ id: "g", dont_text: "اعرض خصم" }), card({ id: "p", item_ids: ["i1"], description: "اعرض خصم" })], "i1");
    expect(r.cards.map((c) => c.id)).toEqual(["p"]); expect(r.overridden).toEqual(["g"]);
  });
  it("9 failed data fetch hands off", () => expect(validateDecision({ action: "reply" }, { unresolved: 0, dataFailed: true, missingRequired: false }).action).toBe("handoff"));
  it("9b missing data asks for info", () => expect(validateDecision({ action: "reply" }, { unresolved: 0, dataFailed: false, missingRequired: true }).action).toBe("ask_info"));
  it("10 unregistered action is refused", () => expect(validateDecision({ action: "refund_customer" }, { unresolved: 0, dataFailed: false, missingRequired: false }).action).toBe("handoff"));
  it("10b unresolved conflict blocks reply", () => expect(validateDecision({ action: "reply" }, { unresolved: 1, dataFailed: false, missingRequired: false }).action).toBe("handoff"));
  it("11 general intent changes only on clear topic change", () => {
    expect(resolveGeneralIntent("طلب سابق", "سؤال فرعي", false)).toBe("طلب سابق");
    expect(resolveGeneralIntent("طلب سابق", "منتج جديد", true)).toBe("منتج جديد");
  });
  it("situations are not duplicated by small wording differences", () => {
    expect(findDuplicateSituation("الشك في الجودة", [{ id: "1", name: "شك في الجوده" }])?.id).toBe("1");
    expect(findDuplicateSituation("طلب استرجاع", [{ id: "1", name: "شك في الجوده" }])).toBeNull();
  });
});

import { matchSituation as ms } from "./index";
describe("matchSituation", () => {
  const ex = [{ id: "a", name: "العميل يسأل عن تفاصيل الاعلان" }, { id: "b", name: "العميل عايز يلغي الطلب" }];
  it("matches wording with and without عن", () => expect(ms("العميل يسأل تفاصيل الإعلان", ex)?.id).toBe("a"));
  it("does not match an unrelated situation", () => expect(ms("العميل يسأل عن موعد التوصيل", ex)).toBeNull());
});

import { priceNeedsItem, resolveCurrentItem } from "./index";
describe("card engine v2", () => {
  it("identical instructions are used once", () => {
    const r = selectCards([card({ id: "a", description: "اعرض الباقات" }), card({ id: "b", description: "اعرض  الباقات" })], null);
    expect(r.cards).toHaveLength(1); expect(r.duplicates).toEqual(["b"]);
  });
  it("general card never blocks a specific card; specific comes first", () => {
    const r = selectCards([card({ id: "g", dont_text: "اذكر السعر" }), card({ id: "p", item_ids: ["i1"], description: "اذكر السعر" })], "i1");
    expect(r.cards.map((c) => c.id)).toEqual(["p"]);
  });
  it("equal-priority real conflict stays unresolved", () => {
    const r = selectCards([card({ id: "a", description: "اعرض خصم" }), card({ id: "b", dont_text: "اعرض خصم" })], null);
    expect(r.unresolved).toHaveLength(1);
  });
  it("current item switches only to a known item, otherwise kept", () => {
    expect(resolveCurrentItem("a", "b", ["a", "b"])).toEqual({ itemId: "b", changed: true });
    expect(resolveCurrentItem("a", null, ["a", "b"])).toEqual({ itemId: "a", changed: false });
    expect(resolveCurrentItem("a", "ghost", ["a", "b"])).toEqual({ itemId: "a", changed: false });
    // A general question (no item proposed) never releases the current item.
    expect(resolveCurrentItem("a", null, ["a", "b"])).toEqual({ itemId: "a", changed: false });
  });
  it("price without identified item asks which one", () => {
    expect(priceNeedsItem(["prices"], null)).toBeTruthy();
    expect(priceNeedsItem(["prices"], "i1")).toBeNull();
    expect(priceNeedsItem(["item_details"], null)).toBeNull();
  });
  it("a store with one active product links it automatically and never asks which one", () => {
    expect(resolveCurrentItem(null, null, ["only"])).toEqual({ itemId: "only", changed: true });
    expect(resolveCurrentItem("only", null, ["only"])).toEqual({ itemId: "only", changed: false });
    expect(priceNeedsItem(["prices"], null, 1)).toBeNull();
  });
  it("with several products the linked one stays until another is named", () => {
    expect(resolveCurrentItem(null, null, ["a", "b"])).toEqual({ itemId: null, changed: false });
    expect(resolveCurrentItem("a", null, ["a", "b"])).toEqual({ itemId: "a", changed: false });
    expect(resolveCurrentItem("a", "b", ["a", "b"])).toEqual({ itemId: "b", changed: true });
  });
});

describe("title-only card selection", () => {
  it("a general card applies on its title alone", () => {
    const r = selectCards([card({ id: "price", title: "استفسار عن أسعار المنتجات" })], null);
    expect(r.cards.map((c) => c.id)).toEqual(["price"]);
  });
  it("an item card for another item never applies", () => {
    expect(selectCards([card({ id: "p", item_ids: ["i2"] })], "i1").cards).toEqual([]);
  });
  it("unrelated title-only cards do not escalate as a conflict", () => {
    const r = selectCards([card({ id: "a", title: "تحية", description: "اعرض خصم" }), card({ id: "b", title: "شكوى", dont_text: "اعرض خصم" })], null);
    expect(r.unresolved).toEqual([]);
  });
});

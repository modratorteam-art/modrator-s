import { describe, expect, it } from "vitest";
import { canSave, choosePath, detectConflicts, findDuplicateSituation, resolveGeneralIntent, selectCards, validateDecision, type GuidanceCard } from "./index";

const card = (p: Partial<GuidanceCard>): GuidanceCard => ({ id: "x", situation_ids: ["s1"], title: "", item_ids: [], description: "", dont_text: "", resolve_text: null, ...p });

describe("guidance acceptance", () => {
  it("1 greeting needs no data queries", () => expect(choosePath({ intent: "greeting", needs: ["none"], dataAlreadyLoaded: false }).path).toBe("no_data"));
  it("2 order question fetches order status", () => expect(choosePath({ intent: "order_status", needs: ["operation_status"], dataAlreadyLoaded: false }).path).toBe("analyze_fetch_compose"));
  it("3 compatible cards are combined", () => {
    const r = selectCards([card({ id: "a", description: "اعتذر" }), card({ id: "b", description: "اعرض خصم" })], [{ id: "s1", explicit: true }], null);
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
    const r = selectCards([card({ id: "g", dont_text: "اعرض خصم" }), card({ id: "p", item_ids: ["i1"], description: "اعرض خصم" })], [{ id: "s1", explicit: true }], "i1");
    expect(r.cards.map((c) => c.id)).toEqual(["p"]); expect(r.overridden).toEqual(["g"]);
  });
  it("7 intent card applies to inferred situation", () => expect(selectCards([card({})], [{ id: "s1", explicit: false }], null).cards).toHaveLength(1));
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

import { priceNeedsItem, resolveCurrentItem, resolveSituations } from "./index";
describe("card engine v2", () => {
  const S = [{ id: "s1", name: "اي حد بيتكلم عن الاعلانات" }, { id: "s2", name: "اذا العميل بيسأل عن السعر" }];
  it("combines several cards of different situations (intent + price + reply style)", () => {
    const r = selectCards([card({ id: "intent", situation_ids: ["s1"], description: "صنف المحادثة اعلانات" }), card({ id: "price", situation_ids: ["s2"], description: "اعرض الباقات" }), card({ id: "style", situation_ids: ["s2"], description: "رد باختصار" })],
      resolveSituations([{ id: "s1", name: "", explicit: false }, { name: "العميل يسأل السعر", explicit: true }], S), null);
    expect(r.cards.map((c) => c.id).sort()).toEqual(["intent", "price", "style"]);
  });
  it("identical instructions are used once", () => {
    const r = selectCards([card({ id: "a", description: "اعرض الباقات" }), card({ id: "b", description: "اعرض  الباقات" })], [{ id: "s1", explicit: true }], null);
    expect(r.cards).toHaveLength(1); expect(r.duplicates).toEqual(["b"]);
  });
  it("general card never blocks a specific card; specific comes first", () => {
    const r = selectCards([card({ id: "g", dont_text: "اذكر السعر" }), card({ id: "p", item_ids: ["i1"], description: "اذكر السعر" })], [{ id: "s1", explicit: true }], "i1");
    expect(r.cards.map((c) => c.id)).toEqual(["p"]);
  });
  it("equal-priority real conflict stays unresolved", () => {
    const r = selectCards([card({ id: "a", description: "اعرض خصم" }), card({ id: "b", dont_text: "اعرض خصم" })], [{ id: "s1", explicit: true }], null);
    expect(r.unresolved).toHaveLength(1);
  });
  it("situations resolve by id or by meaning-tolerant wording, deduped", () => {
    expect(resolveSituations([{ id: "s2", name: "x", explicit: false }, { name: "العميل بيسأل السعر", explicit: true }], S)).toEqual([{ id: "s2", explicit: true }]);
    expect(resolveSituations([{ id: "nope", name: "موعد التوصيل", explicit: true }], S)).toEqual([]);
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

describe("legacy selection never drops title-only cards", () => {
  it("a general card with empty situation_ids applies without any detected situation", () => {
    const r = selectCards([card({ id: "price", title: "استفسار عن أسعار المنتجات", situation_ids: [] })], [], null);
    expect(r.cards.map((c) => c.id)).toEqual(["price"]);
  });
  it("a card requested in the plan applies even if its legacy situation was not detected", () => {
    expect(selectCards([card({ id: "a", situation_ids: ["s9"] })], [], null, [], ["a"]).cards.map((c) => c.id)).toEqual(["a"]);
  });
  it("a legacy-linked card whose situation was not detected stays out", () => {
    expect(selectCards([card({ id: "a", situation_ids: ["s9"] })], [], null).cards).toEqual([]);
  });
  it("an item card for another item never applies", () => {
    expect(selectCards([card({ id: "p", situation_ids: [], item_ids: ["i2"] })], [], "i1").cards).toEqual([]);
  });
  it("unrelated title-only cards do not escalate as a conflict", () => {
    const r = selectCards([card({ id: "a", title: "تحية", situation_ids: [], description: "اعرض خصم" }), card({ id: "b", title: "شكوى", situation_ids: [], dont_text: "اعرض خصم" })], [], null);
    expect(r.unresolved).toEqual([]);
  });
});

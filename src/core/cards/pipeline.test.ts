import { describe, it, expect } from "vitest";
import { buildMatchFile, parseClassified, parseDecisions, validateDecision, normalizeItem, type ExistingEntry } from "./pipeline";

const old = { id: "u1", ...normalizeItem({ section_name: "الشحن", section_id: "shipping", info_name: "شحن القاهرة", info_id: "ship_cairo", info_value: "40" }) } as ExistingEntry;
const other = { id: "u2", ...normalizeItem({ section_name: "الاستبدال", section_id: "returns", info_name: "مدة الاستبدال", info_id: "return_days", info_value: "7" }) } as ExistingEntry;

describe("card pipeline", () => {
  it("reads the saved classification schema and preserves shipping price, duration and all controls", () => {
    const result = parseClassified({ new_information: [{ section_id: "shipping", section_name: "الشحن", information_id: "ship_cairo", information_name: "التوصيل", value: "75",
      usage_controls: { when_to_use: ["سؤال عن الشحن"], when_not_to_use: ["استلام من الفرع"], conditions: ["حسب المحافظة والعنوان"], controls: ["لا تغير السعر"] },
      target_audience: { use_with: ["كل العملاء"], do_not_use_with: ["الاستلام المباشر"] }, settings: { priority: "عالية", status: "active", source_method: "ثابتة", updated_at: null },
      usage_cases: ["مصر"], instructions: ["ممكن حضرتك تعرفنى العنوان فين؟"], exceptions: [], details: ["من 3 إلى 5 أيام"], notes: ["للبيت"], classification_status: "classified" }],
      related_information_requests: [{ information_id: "ship_cairo" }] });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ info_value: "75", info_id: "ship_cairo", use_when: '["سؤال عن الشحن"]', do_not_use_when: '["استلام من الفرع"]', use_with_whom: '["كل العملاء"]' });
    expect(JSON.parse(result.items[0]?.usage_conditions ?? "{}")).toEqual({ conditions: ["حسب المحافظة والعنوان"], controls: ["لا تغير السعر"] });
    expect(JSON.parse(result.items[0]?.notes ?? "{}")).toMatchObject({ details: ["من 3 إلى 5 أيام"], instructions: ["ممكن حضرتك تعرفنى العنوان فين؟"], notes: ["للبيت"] });
    expect(buildMatchFile(result.items, result.requests, [old, other]).related_old_info.map((e) => e.id)).toEqual(["u1"]);
  });
  it("keeps missing classification identifiers empty instead of inventing them", () => {
    const { items } = parseClassified({ new_information: [{ information_id: null, information_name: "مدة التوصيل", value: "3 إلى 5 أيام", section_id: null, classification_status: "needs_new_classification" }] });
    expect(items[0]).toMatchObject({ info_id: "", section_id: "", classification_status: "needs_new_classification" });
  });
  it("preserves the old flat classification schema", () => {
    expect(parseClassified({ new_info: [old], related_requests: [{ info_id: "ship_cairo" }] }).items[0]).toMatchObject({ info_value: "40", info_id: "ship_cairo" });
  });
  it("maps native matching decisions by identity rather than output order", () => {
    const items = [old, other];
    const decisions = parseDecisions({ matching_results: [
      { new_information: { information_id: "return_days" }, decision: { action: "request_review", reason: "راجع المدة" } },
      { new_information: { information_id: "ship_cairo" }, decision: { action: "update", target_information_id: "u1" }, execution_data: { update_data: { value: "75" } } },
    ] }, 2, items);
    expect(decisions[0]).toMatchObject({ index: 0, kind: "update", target_id: "u1", changes: { info_value: "75" } });
    expect(decisions[1]).toMatchObject({ index: 1, kind: "review", reason: "راجع المدة" });
  });
  it("routes ambiguous native identities to review without updating an arbitrary row", () => {
    const items = [normalizeItem({ info_name: "التوصيل", info_value: "75" }), normalizeItem({ info_name: "التوصيل", info_value: "75" })];
    expect(parseDecisions({ matching_results: [{ new_information: { information_name: "التوصيل" }, decision: { action: "update" } }] }, 2, items).map((d) => d.kind)).toEqual(["review", "review"]);
  });
  it("maps explicit conflict and ignore decisions without silently treating them as missing", () => {
    expect(parseDecisions({ matching_results: [
      { new_information: { information_id: "ship_cairo" }, decision: { action: "create_conflict", target_information_id: "u1" } },
      { new_information: { information_id: "return_days" }, decision: { action: "ignore", target_information_id: "u2" } },
    ] }, 2, [old, other]).map((d) => d.kind)).toEqual(["conflict", "ignore"]);
  });
  it("match file holds only the requested old info", () => {
    const f = buildMatchFile([normalizeItem({ info_name: "شحن القاهرة", info_value: "50" })], [{ info_id: "ship_cairo" }], [old, other]);
    expect(f.related_old_info.map((e) => e.id)).toEqual(["u1"]);
  });
  it("reprocessing always puts the origin entry in the match file even when stage 3 did not request it", () => {
    const f = buildMatchFile([normalizeItem({ info_name: "شحن القاهرة", info_value: "60" })], [{ info_id: "return_days" }], [old, other], old.id);
    expect(f.related_old_info.map((e) => e.id).sort()).toEqual([old.id, other.id].sort());
  });
  it.each(["ship_cairo", "info_ship_cairo"])("matches full and bare information ids without rewriting them: %s", (info_id) => {
    const f = buildMatchFile([normalizeItem({ info_name: "شحن القاهرة", info_value: "50" })], [{ info_id }], [old, other]);
    expect(f.related_old_info).toEqual([old]);
    expect(f.related_old_info[0]?.info_id).toBe("ship_cairo");
  });
  it("matches an unambiguous name but never chooses arbitrarily between duplicate names", () => {
    const item = normalizeItem({ info_name: "شحن القاهرة", info_value: "50" });
    expect(buildMatchFile([item], [{ info_name: "شحن القاهرة" }], [old, other]).related_old_info).toEqual([old]);
    expect(buildMatchFile([item], [{ info_name: "شحن القاهرة" }], [old, { ...other, info_name: old.info_name }]).related_old_info).toEqual([]);
    expect(buildMatchFile([item], [{ info_name: "شحن القاهرة", section_id: "shipping" }], [old, { ...other, info_name: old.info_name }]).related_old_info).toEqual([old]);
  });
  it("accepts bare identity and target ids in native decisions", () => {
    const items = [{ ...old, info_id: "info_ship_cairo" }];
    const [decision] = parseDecisions({ matching_results: [{ new_information: { information_id: "ship_cairo" }, decision: { action: "update", target_information_id: "info_ship_cairo" }, execution_data: { update_data: { value: "75" } } }] }, 1, items);
    expect(decision).toMatchObject({ index: 0, kind: "update", target_id: "info_ship_cairo", changes: { info_value: "75" } });
    expect(validateDecision(decision!, items[0], [old])).toBeNull();
  });
  it("items without a decision go to review", () => {
    const d = parseDecisions({ decisions: [{ index: 0, decision: "create" }] }, 2);
    expect(d.map((x) => x.kind)).toEqual(["create", "review"]);
  });
  it("update must target a fetched old entry", () => {
    const item = normalizeItem({ section_name: "الشحن", info_name: "شحن القاهرة", info_value: "50" });
    expect(validateDecision({ index: 0, type: "", kind: "update", target_id: "u2", changes: { info_value: "50" }, reason: "", match: "" }, item, [old])).not.toBeNull();
    expect(validateDecision({ index: 0, type: "", kind: "update", target_id: "u1", changes: { info_value: "50" }, reason: "", match: "" }, item, [old])).toBeNull();
  });
});

import { singleItem as _single } from "./pipeline";
describe("one guidance card = one information", () => {
  it("folds extra items into the first item's notes", () => {
    const base = normalizeItem({ info_name: "شحن القطاعي", info_value: "75 ج" });
    const extra = normalizeItem({ info_name: "شحن الجملة", info_value: "نظام مختلف" });
    const out = _single([base, extra]);
    expect(out).toHaveLength(1);
    expect(out[0]!.info_name).toBe("شحن القطاعي");
    expect(out[0]!.notes).toContain("شحن الجملة");
  });
});

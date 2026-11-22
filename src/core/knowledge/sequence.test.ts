import { describe, it, expect } from "vitest";
import { isNoOpProposal, checkedFirst } from "./index";

const index = { sources: [{ source_type: "policy", source_id: "p1", title: "الاسترجاع" }] } as never;
describe("owner assistant sequence", () => {
  it("drops an update identical to current except punctuation", () =>
    expect(isNoOpProposal({ action_type: "update", payload: { body: "الاسترجاع خلال 14 يوم." } }, { body: "الاسترجاع خلال 14 يوم" })).toBe(true));
  it("keeps an update that changes meaning", () =>
    expect(isNoOpProposal({ action_type: "update", payload: { body: "الاسترجاع خلال 7 أيام" } }, { body: "الاسترجاع خلال 14 يوم" })).toBe(false));
  it("blocks editing a record whose values were not retrieved", () =>
    expect(checkedFirst({ action_type: "update", source_type: "policy", record_id: "p1" }, index, [])).toBe(false));
  it("allows editing after retrieving its values", () =>
    expect(checkedFirst({ action_type: "update", source_type: "policy", record_id: "p1" }, index, [{ source_type: "policy", source_id: "p1" }])).toBe(true));
  it("blocks creating when same-type records exist but none were checked", () =>
    expect(checkedFirst({ action_type: "create", source_type: "policy", record_id: null }, index, [])).toBe(false));
  it("allows creating when nothing of that type exists", () =>
    expect(checkedFirst({ action_type: "create", source_type: "guidance", record_id: null }, index, [])).toBe(true));
});

import { describe, expect, it } from "vitest";
import { subsectionId } from "./identifiers";

const item = { section_id: "sec_2e22644d", subsection_name: "تحيات", subsection_id: "" };
describe("subsection identifiers", () => {
  it("assigns an id when the AI supplies a name without an id", () => {
    expect(subsectionId(item, [], () => "sub_12345678")).toBe("sub_12345678");
  });
  it("reuses the same subsection in the same section", () => {
    expect(subsectionId(item, [{ ...item, subsection_id: "sub_existing" }])).toBe("sub_existing");
  });
  it("does not borrow an id from another section", () => {
    expect(subsectionId(item, [{ ...item, section_id: "sec_other", subsection_id: "sub_other" }], () => "sub_new")).toBe("sub_new");
  });
  it("keeps distinct siblings distinct even when the supplied id collides", () => {
    expect(subsectionId({ ...item, subsection_id: "sub_other" }, [{ ...item, subsection_name: "التواصل", subsection_id: "sub_other" }], () => "sub_new")).toBe("sub_new");
  });
  it("leaves the id empty when there is no subsection", () => {
    expect(subsectionId({ ...item, subsection_name: " ", subsection_id: "sub_old" }, [])).toBe("");
  });
  it("reuses ids allocated earlier in the same batch", () => {
    const first = { ...item, subsection_id: subsectionId(item, [], () => "sub_batch") };
    expect(subsectionId(item, [first], () => "sub_wrong")).toBe("sub_batch");
  });
});
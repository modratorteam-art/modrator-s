import { describe, expect, it } from "vitest";
import { humanSummary, reprocessText } from "./human";
describe("humanSummary", () => {
  it("joins name, value and conditions", () => {
    expect(humanSummary({ info_name: "شحن القاهرة", info_value: "50 جنيه", use_when: "يسأل عن الشحن" })).toBe("شحن القاهرة: 50 جنيه، بتتقال لما يسأل عن الشحن");
  });
  it("reprocess text names the existing entry id", () => {
    expect(reprocessText({ info_name: "س", info_id: "info_1", section_name: "ق" }, " جديد ")).toContain("info_1");
  });
});

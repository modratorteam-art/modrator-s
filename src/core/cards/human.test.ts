import { describe, expect, it } from "vitest";
import { formatExecutiveValue, humanSummary, reprocessText } from "./human";

describe("humanSummary", () => {
  it("joins name, value and conditions", () => {
    expect(humanSummary({ info_name: "شحن القاهرة", info_value: "50 جنيه", use_when: "يسأل عن الشحن" })).toBe("شحن القاهرة: 50 جنيه، بتتقال لما يسأل عن الشحن");
  });

  it("keeps the owner's edited description as pure human text", () => {
    expect(humanSummary({ info_name: "الشحن", info_value: "50 جنيه", notes: "الشحن للسادات بخمسين جنيه وبيوصل خلال تلات أيام" })).toBe("الشحن للسادات بخمسين جنيه وبيوصل خلال تلات أيام");
  });

  it("explains structured pipeline notes without printing system metadata or JSON", () => {
    const summary = humanSummary({
      info_name: "رد الفعل المتوقع",
      info_value: "تهدئة العميل والإشارة إلى سبب التأخر",
      notes: JSON.stringify({
        source_updated_at: null,
        classification_status: "classified",
        usage_cases: [],
        instructions: ["الإشارة إلى وجود مشكلة في نظام الشحن"],
        exceptions: [],
        details: ["وقتها دلوقتي"],
        notes: [],
      }),
    });
    expect(summary).toContain("رد الفعل المتوقع: تهدئة العميل والإشارة إلى سبب التأخر");
    expect(summary).toContain("المطلوب: الإشارة إلى وجود مشكلة في نظام الشحن");
    expect(summary).toContain("التفاصيل: وقتها دلوقتي");
    expect(summary).not.toMatch(/source_updated_at|classification_status|usage_cases|instructions|[{}\[\]]/);
  });

  it("omits empty executive arrays and explains non-empty usage conditions", () => {
    expect(formatExecutiveValue("[]")).toBe("");
    expect(formatExecutiveValue('{"conditions":[],"controls":[]}')).toBe("");
    expect(formatExecutiveValue('{"conditions":["حسب العنوان"],"controls":["السعر ثابت"]}')).toBe("الشروط: حسب العنوان\nالضوابط: السعر ثابت");
  });

  it("reprocess text names the existing entry id", () => {
    expect(reprocessText({ info_name: "س", info_id: "info_1", section_name: "ق" }, " جديد ")).toContain("info_1");
  });
});

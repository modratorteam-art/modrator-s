import { describe, it, expect } from "vitest";
import { humanize, reportAsMessage, normalizeReport, REPORT_SECTIONS } from "./report";

const rep = normalizeReport({ sections: Object.fromEntries(REPORT_SECTIONS.map((s) => [s.key, { status: "available", content: `محتوى ${s.key} الساعة 12:18 يوم 24/11 «نص» **مهم** (قوس)` }])) });

describe("owner diagnosis message", () => {
  it("hides customer, last question, summary and draft unless asked", () => {
    const m = reportAsMessage(rep, "ليه مردش");
    for (const k of ["customer", "last_question", "summary", "ai_response"]) expect(m).not.toContain(`محتوى ${k}`);
  });
  it("shows the six sections in the fixed order", () => {
    const m = reportAsMessage(rep, "ليه مردش");
    const idx = ["understanding", "product", "cards", "pipeline", "handover", "fix"].map((k) => m.indexOf(`محتوى ${k}`));
    expect(idx.every((x, i) => x >= 0 && (i === 0 || x > idx[i - 1]!))).toBe(true);
  });
  it("adds a private section when the owner asks for it", () => {
    expect(reportAsMessage(rep, "ايه اسم العميل")).toContain("محتوى customer");
  });
  it("strips dates, times, symbols and brackets", () => {
    expect(humanize("رد الساعة 12:18 يوم 24/11 «نص» **مهم** (قوس) 2026-11-24T12:18:59Z")).toBe("رد نص مهم قوس");
  });
});

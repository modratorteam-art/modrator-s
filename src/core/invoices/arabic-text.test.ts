import { describe, expect, it } from "vitest";
import { sanitizePdfText, splitVisualBidiRuns, wrapAndClampText } from "./arabic-text";

describe("arabic text", () => {
  it("splits mixed Arabic and numeric text into visual raw runs", () => {
    const runs = splitVisualBidiRuns("خدمة العملاء: 01102713717");
    expect(runs).toEqual([
      { text: "01102713717", isRtl: false },
      { text: "خدمة العملاء: ", isRtl: true },
    ]);
    expect(runs.flatMap((run) => [...run.text]).some((char) => /[\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(char))).toBe(
      false,
    );
  });

  it("keeps dates and times as unreversed LTR runs", () => {
    const runs = splitVisualBidiRuns("تاريخ الطلب: 26 ديسمبر 2026، 12:33 ص");
    expect(runs.filter((run) => !run.isRtl).map((run) => run.text)).toEqual(
      expect.arrayContaining(["26", "2026", "12:33"]),
    );
    expect(runs.flatMap((run) => [...run.text]).some((char) => /[\uFB50-\uFDFF\uFE70-\uFEFF]/u.test(char))).toBe(
      false,
    );
  });

  it("keeps fully LTR identifiers and money in one raw run", () => {
    expect(splitVisualBidiRuns("#8C3A15E8", "ltr")).toEqual([
      { text: "#8C3A15E8", isRtl: false },
    ]);
    expect(splitVisualBidiRuns("1,500 EGP", "ltr")).toEqual([
      { text: "1,500 EGP", isRtl: false },
    ]);
  });

  it("sanitizes unsupported characters and wraps to max lines and width", () => {
    expect(sanitizePdfText("نص\u0000 آمن 😀")).toBe("نص آمن ");
    const measure = (value: string) => value.length * 5;
    const lines = wrapAndClampText("one two three four", 40, 2, measure);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatch(/\.\.\.$/u);
    expect(lines.every((line) => measure(line) <= 40)).toBe(true);
  });
});

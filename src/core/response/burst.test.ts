import { describe, expect, it } from "vitest";
import { burstText, debounceRemainingMs, earlierBurst, type BurstMessage } from "./burst";

const at = (s: number) => new Date(Date.UTC(2026, 0, 1, 12, 0, s)).toISOString();
const m = (id: string, direction: string, body: string, s: number): BurstMessage => ({ id, direction, body, created_at: at(s) });

describe("message bursts", () => {
  it("collects consecutive unanswered inbound messages before the current one", () => {
    const t = [m("o", "outbound", "أهلاً", 0), m("a", "inbound", "عايز أسأل", 10), m("b", "inbound", "عن السعر", 12), m("c", "inbound", "بتاع الباقة الكبيرة", 14)];
    expect(earlierBurst(t, 3).map((x) => x.id)).toEqual(["a", "b"]);
    expect(burstText(earlierBurst(t, 3), "بتاع الباقة الكبيرة")).toBe("عايز أسأل\nعن السعر\nبتاع الباقة الكبيرة");
  });
  it("stops at our last reply", () => {
    const t = [m("a", "inbound", "سؤال قديم", 0), m("o", "outbound", "رد", 5), m("b", "inbound", "جديد", 10)];
    expect(earlierBurst(t, 2)).toEqual([]);
  });
  it("stops when the gap between messages is longer than 90 seconds", () => {
    const t = [m("a", "inbound", "قديم", 0), m("b", "inbound", "جديد", 100)];
    expect(earlierBurst(t, 1)).toEqual([]);
  });
  it("skips earlier messages that were already answered by a reply sent after them", () => {
    const t = [m("a", "inbound", "أول", 0), m("b", "inbound", "تاني", 2), m("o", "outbound", "رد على الأول", 3)];
    expect(earlierBurst(t, 1)).toEqual([]);
  });
  it("ignores notes and empty media-only bodies", () => {
    const t = [m("a", "inbound", "", 0), m("n", "note", "ملاحظة", 1), m("b", "inbound", "عندكم توصيل؟", 2), m("c", "inbound", "للمعادي", 3)];
    expect(earlierBurst(t, 3).map((x) => x.id)).toEqual(["b"]);
  });
  it("caps the burst at 5 earlier messages", () => {
    const t = Array.from({ length: 9 }, (_, i) => m(`x${i}`, "inbound", `رسالة ${i}`, i));
    expect(earlierBurst(t, 8)).toHaveLength(5);
  });
  it("single message stays unchanged", () => {
    expect(burstText([], "مرحبا")).toBe("مرحبا");
  });
  it("debounce waits only what is left of the window since arrival", () => {
    const now = Date.parse(at(10));
    expect(debounceRemainingMs(at(10), 1500, now)).toBe(1500);
    expect(debounceRemainingMs(at(9), 1500, now)).toBe(500);
    expect(debounceRemainingMs(at(0), 1500, now)).toBe(0);
    expect(debounceRemainingMs(at(10), 0, now)).toBe(0);
  });
});

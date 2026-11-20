import { describe, expect, it } from "vitest";
import { isSuperseded } from "./stale";

describe("stale reply guard", () => {
  it("blocks a reply when a newer customer message arrived", () => {
    expect(isSuperseded("2026-01-01T10:00:00Z", "m1", { id: "m2", created_at: "2026-01-01T10:00:02Z" })).toBe(true);
  });
  it("sends when the reply's message is still the latest", () => {
    expect(isSuperseded("2026-01-01T10:00:00Z", "m1", { id: "m1", created_at: "2026-01-01T10:00:00Z" })).toBe(false);
  });
  it("sends when the only other inbound is older", () => {
    expect(isSuperseded("2026-01-01T10:00:05Z", "m2", { id: "m1", created_at: "2026-01-01T10:00:00Z" })).toBe(false);
  });
  it("never blocks when the message time is unknown", () => {
    expect(isSuperseded(null, "m1", { id: "m2", created_at: "2026-01-01T10:00:02Z" })).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { detectSource, fingerprintMatches, formatUpdateTime, latestTime, orderCandidates, projectIdFrom } from "./repo-update";

describe("repo update", () => {
  it("marks Lovable bot commits as Lovable", () => {
    expect(detectSource(["gpt-engineer-app[bot]", null])).toBe("lovable");
  });
  it("marks any other pusher as external", () => {
    expect(detectSource(["Cameron", "web-flow"])).toBe("external");
  });
  it("uses the newest of push and commit time", () => {
    expect(latestTime("2026-11-24T12:02:36Z", "2026-11-24T12:40:00Z")).toBe("2026-11-24T12:40:00Z");
  });
  it("shows the time to the minute", () => {
    expect(formatUpdateTime("2026-11-24T12:42:59Z", "en-GB", "UTC")).toContain("12:42");
  });
});

describe("repo auto-detection", () => {
  it("recognizes this project's code by its backend id", () => {
    expect(fingerprintMatches('project_id = "abc123"\n', "abc123")).toBe(true);
    expect(fingerprintMatches('project_id = "other"\n', "abc123")).toBe(false);
  });
  it("checks the most recently pushed repositories first and skips archived ones", () => {
    const order = orderCandidates([
      { full_name: "me/old", pushed_at: "2026-11-01T00:00:00Z" },
      { full_name: "me/new", pushed_at: "2026-11-24T00:00:00Z" },
      { full_name: "me/archived", pushed_at: "2026-11-30T00:00:00Z", archived: true },
    ]).map((r) => r.full_name);
    expect(order).toEqual(["me/new", "me/old"]);
  });
  it("derives the backend id from the URL when not configured", () => {
    expect(projectIdFrom(null, "https://abc123.supabase.co")).toBe("abc123");
  });
});

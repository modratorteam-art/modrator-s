import { access, readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("event-driven deployment", () => {
  it("does not register any Vercel scheduled jobs", async () => {
    const config = JSON.parse(await readFile("vercel.json", "utf8")) as Record<string, unknown>;
    expect(config).not.toHaveProperty("crons");
  });
  it("removes the obsolete scheduled maintenance route", async () => {
    await expect(access("src/routes/api/public/cron/workflow-timeouts.ts")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
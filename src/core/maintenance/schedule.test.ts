import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("Vercel maintenance schedule", () => {
  it("schedules the authenticated maintenance endpoint every ten minutes", async () => {
    const config = JSON.parse(await readFile("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(config.crons).toEqual([{ path: "/api/public/cron/workflow-timeouts", schedule: "*/10 * * * *" }]);
  });
});
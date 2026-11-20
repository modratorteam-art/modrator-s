import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND } from "./brand";

describe("brand images", () => {
  it.each(Object.entries(BRAND))("%s is a same-site link, not an external CDN", (_name, url) => {
    expect(url).not.toMatch(/^\/\/|^https?:|__l5e/);
  });
  it("logo and icon files are stored in the repo", () => {
    for (const f of ["modrator-icon.png", "modrator-logo.png"]) expect(existsSync(join(process.cwd(), "src/assets/brand", f))).toBe(true);
    expect(existsSync(join(process.cwd(), "public/favicon.png"))).toBe(true);
  });
});

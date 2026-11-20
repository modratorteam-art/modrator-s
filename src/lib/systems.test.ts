import { describe, expect, it } from "vitest";
import { SYSTEM_IDS, resolveSystem } from "./systems";

describe("business systems", () => {
  it("has exactly services and ecommerce", () => {
    expect(SYSTEM_IDS.sort()).toEqual(["ecommerce", "services"]);
  });
  it("falls back to services for unknown values", () => {
    expect(resolveSystem("other")).toBe("services");
    expect(resolveSystem("ecommerce")).toBe("ecommerce");
  });
});

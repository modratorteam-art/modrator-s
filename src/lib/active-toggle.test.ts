import { describe, expect, it } from "vitest";
import { activePatch } from "./active-toggle";
describe("activePatch", () => {
  it("archives a customer when off", () => expect(activePatch("customers", false)).toEqual({ status: "archived" }));
  it("uses is_active for orders", () => expect(activePatch("orders", false)).toEqual({ is_active: false }));
  it("reactivates an item", () => expect(activePatch("catalog_items", true)).toEqual({ status: "active" }));
});

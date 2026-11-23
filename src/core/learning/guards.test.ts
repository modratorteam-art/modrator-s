import { describe, expect, it } from "vitest";
import { approvalChecks, canApprove } from "./guards";

const base = { section: "general" as const, kind: "new_info" as const, body: "خلال 14 يوم", title: "نظام الاسترجاع", itemId: null, variantId: null, customerId: null, conflictPending: false };
describe("approval checks", () => {
  it("enables approval when all conditions hold", () => expect(canApprove(base)).toBe(true));
  it("blocks without a reply", () => expect(canApprove({ ...base, body: " " })).toBe(false));
  it("blocks product section without a product", () => expect(canApprove({ ...base, section: "product" })).toBe(false));
  it("blocks while a conflict is unresolved", () => expect(canApprove({ ...base, conflictPending: true })).toBe(false));
  it("blocks greetings", () => expect(approvalChecks({ ...base, kind: "human_only" }).find((c) => c.id === "learnable")!.ok).toBe(false));
});

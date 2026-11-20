import { describe, expect, it } from "vitest";
import { approvalChecks, canApprove, findKnowledgeConflicts } from "./guards";

const base = { section: "general" as const, kind: "new_info" as const, body: "خلال 14 يوم", title: "نظام الاسترجاع", itemId: null, variantId: null, customerId: null, conflictPending: false };
describe("approval checks", () => {
  it("enables approval when all conditions hold", () => expect(canApprove(base)).toBe(true));
  it("blocks without a reply", () => expect(canApprove({ ...base, body: " " })).toBe(false));
  it("blocks product section without a product", () => expect(canApprove({ ...base, section: "product" })).toBe(false));
  it("blocks while a conflict is unresolved", () => expect(canApprove({ ...base, conflictPending: true })).toBe(false));
  it("blocks greetings", () => expect(approvalChecks({ ...base, kind: "human_only" }).find((c) => c.id === "learnable")!.ok).toBe(false));
});
describe("knowledge conflicts", () => {
  it("flags same question with different answers", () => {
    const r = findKnowledgeConflicts([
      { id: "1", title: "نظام الاسترجاع", body: "خلال 14 يوم", updatedAt: "" },
      { id: "2", title: "نظام الاسترجاع ايه", body: "خلال 7 أيام", updatedAt: "" },
    ]);
    expect(r).toHaveLength(1); expect(r[0]!.reason).toContain("أرقام");
  });
  it("ignores identical answers", () => expect(findKnowledgeConflicts([
    { id: "1", title: "الشحن", body: "مجاني", updatedAt: "" }, { id: "2", title: "الشحن", body: "مجاني", updatedAt: "" }]).length).toBe(0));
});

import { inventedLinks } from "./approval";
describe("approved answers never carry invented links", () => {
  it("flags a link the owner never wrote", () => {
    expect(inventedLinks("اتفضل الصور: https://your-image-link-here.com", "ابعتله صور الشنطة")).toEqual(["https://your-image-link-here.com"]);
  });
  it("keeps a link the owner wrote", () => {
    expect(inventedLinks("الكتالوج هنا https://shop.example.com/bag", "ابعتله الكتالوج https://shop.example.com/bag")).toEqual([]);
  });
});

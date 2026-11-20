import { describe, it, expect } from "vitest";
import { classifyCandidate, resolveConflict } from "./index";
describe("manual learning", () => {
  it("greetings are human-only, never new info", () => expect(classifyCandidate({ question: "شكرا" }).kind).toBe("human_only"));
  it("size questions go to variants", () => expect(classifyCandidate({ question: "هل في مقاس XL؟", itemId: "i" }).section).toBe("variant"));
  it("order questions go to orders", () => expect(classifyCandidate({ question: "فين طلبي من امبارح" }).section).toBe("order"));
  it("non-field question on a known item goes to general", () => expect(classifyCandidate({ question: "هل يصلح للأطفال؟", itemId: "i" }).section).toBe("general"));
  it("return policy on a known item goes to general, not product", () => expect(classifyCandidate({ question: "طب ونظام الاسترجاع ايه ؟", itemId: "i" }).section).toBe("general"));
  it("one-word attribute question on a known item goes to product with its field", () => {
    const c = classifyCandidate({ question: "حجمها", itemId: "i" });
    expect(c.section).toBe("product"); expect(c.attribute).toBe("الحجم"); expect(c.kind).toBe("missing_data");
  });
  it("empty text is human-only", () => expect(classifyCandidate({ question: "" }).kind).toBe("human_only"));
  it("keep never changes current value", () => expect(resolveConflict("قديم", "جديد", "keep")).toBe("قديم"));
  it("merge keeps both", () => expect(resolveConflict("قديم", "جديد", "merge")).toBe("قديم\nجديد"));
});

import { applySectionVerdict } from "./index";
describe("AI section verdict", () => {
  it("uses the AI section", () => expect(applySectionVerdict({ section: "general" }, "product", { itemId: true, variantId: false })).toBe("general"));
  it("product without an item falls back to general", () => expect(applySectionVerdict({ section: "product" }, "general", { itemId: false, variantId: false })).toBe("general"));
  it("invalid AI output keeps the engine classification", () => expect(applySectionVerdict(null, "order", { itemId: false, variantId: false })).toBe("order"));
});

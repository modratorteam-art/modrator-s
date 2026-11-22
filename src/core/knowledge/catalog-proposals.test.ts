import { describe, it, expect } from "vitest";
import { buildKnowledgeIndex, validateProposal } from "./index";
import { isPlaceholderMissing } from "@/core/intent";

const index = buildKnowledgeIndex([
  { source_type: "item", source_id: "i1", title: "شنطة باسوورد" },
  { source_type: "variant", source_id: "v1", title: "شنطة باسوورد — جملة" },
  { source_type: "shipping", source_id: "s1", title: "القاهرة" },
]);
const facts = [{ text: "صاحب المتجر قال", nature: "confirmed" }];

describe("assistant can propose product/variant/offer changes", () => {
  it("accepts a variant price update", () => {
    const r = validateProposal({ action_type: "update", source_type: "variant", record_id: "v1", payload: { price: 130 }, facts }, index, "ecommerce");
    expect(r.ok && r.proposal.payload).toEqual({ price: 130 });
  });
  it("accepts creating a product with pictures", () => {
    const r = validateProposal({ action_type: "create", source_type: "item", payload: { name: "شنطة جديدة", price: 300, image_urls: ["ws/catalog/a.jpg"] }, facts }, index, "ecommerce");
    expect(r.ok).toBe(true);
  });
  it("accepts creating an offer", () => {
    expect(validateProposal({ action_type: "create", source_type: "offer", payload: { name: "عرض", offer_type: "order_addon", item_id: "i1" }, facts }, index, "ecommerce").ok).toBe(true);
  });
  it("shipping stays read-only", () => {
    expect(validateProposal({ action_type: "update", source_type: "shipping", record_id: "s1", payload: { price: 50 }, facts }, index, "ecommerce").ok).toBe(false);
  });
});

describe("placeholder missing info", () => {
  it("'none' is not missing info", () => { expect(isPlaceholderMissing("none")).toBe(true); expect(isPlaceholderMissing("لا يوجد")).toBe(true); });
  it("a real gap stays", () => { expect(isPlaceholderMissing("المقاس")).toBe(false); });
});

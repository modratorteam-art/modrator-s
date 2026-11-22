import { describe, it, expect } from "vitest";
import { runReview } from "./review";
import { buildKnowledgeIndex } from "./index";

describe("review carries item option prices", () => {
  it("passes price_options with the item even when only name was requested", async () => {
    const index = buildKnowledgeIndex([{ source_type: "item", source_id: "bag", title: "شنطة باسوورد" }]);
    const seen: any[] = [];
    let n = 0;
    await runReview({ draftId: "d", reason: "مفيش سعر", question: "سعر شنطة باسوورد كام؟", itemName: "شنطة باسوورد", answeredAfter: false }, {}, index, {
      step: async (input: any) => { seen.push(input); return n++ === 0 ? { needed_sources: [{ source_type: "item", source_id: "bag", fields: ["name"] }] } : { decision: "uncertain" }; },
      fetch: async () => ({ name: "شنطة باسوورد", price: null, price_options: [{ name: "قطاعي", price: 220 }, { name: "جملة", price: 180 }] }),
    });
    expect(seen[1].retrieved[0].data.price_options).toEqual([{ name: "قطاعي", price: 220 }, { name: "جملة", price: 180 }]);
  });
});

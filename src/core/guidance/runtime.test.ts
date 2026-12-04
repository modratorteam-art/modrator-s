import { describe, expect, it } from "vitest";
import type { GuidanceCard } from "./types";
import { defaultProductId, hasGuidanceHandover, trustedConditionalStatements } from "./runtime";
import { parseExtractedCards } from "@/lib/guidance.server";

const makeCard = (patch: Partial<GuidanceCard> = {}): GuidanceCard => ({
  id: "card-1",
  workspace_id: "workspace-1",
  prompt_id: null,
  title: "منتج افتراضي",
  card_type: "behavior_rule",
  scope: "product",
  activation: { intents: [], keywords: [], product_id: null, scopes: ["product"] },
  content: "استخدم الشنطة الافتراضية",
  active: true,
  priority: 50,
  product_id: "product-1",
  section: null,
  source_reference: null,
  target_capability: "C15.default_product",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  ...patch,
});

describe("guidance runtime behavior", () => {
  it("uses a configured default only for generic product or purchase requests", () => {
    const configured = makeCard();
    expect(defaultProductId([configured], { intent: "purchase", message: "عايز أطلب" })).toBe(
      "product-1",
    );
    expect(defaultProductId([configured], { intent: "product_inquiry", message: "بكام؟" })).toBe(
      "product-1",
    );
    expect(
      defaultProductId([configured], { intent: "greeting", message: "صباح الخير" }),
    ).toBeNull();
    expect(defaultProductId([configured], { intent: "purchase", message: "عايز أطلب" })).not.toBe(
      "some-unlisted-id",
    );
  });

  it("does not choose between equally prioritized conflicting defaults", () => {
    expect(
      defaultProductId([makeCard(), makeCard({ id: "card-2", product_id: "product-2" })], {
        intent: "purchase",
        message: "عايز أطلب",
      }),
    ).toBeNull();
  });

  it("executes only a safe handover card and only trusts conditional facts", () => {
    const route = makeCard({
      card_type: "routing_override",
      target_capability: "K11.safe_handover",
    });
    const fact = makeCard({
      id: "fact",
      card_type: "conditional_fact",
      content: "التوصيل خلال يومين",
    });
    const behavior = makeCard({
      id: "behavior",
      card_type: "behavior_rule",
      content: "استخدم أسلوبًا لطيفًا",
    });
    expect(hasGuidanceHandover([route])).toBe(true);
    expect(hasGuidanceHandover([behavior])).toBe(false);
    expect(
      hasGuidanceHandover([
        makeCard({ card_type: "conditional_fact", target_capability: "K11.safe_handover" }),
      ]),
    ).toBe(false);
    expect(trustedConditionalStatements([fact, behavior])).toEqual(["التوصيل خلال يومين"]);
  });

  it("repairs curly quotes and retains individually valid cards", () => {
    const result = parseExtractedCards(
      '{“cards”:[{“title”:"قاعدة الشحن","card_type":"conditional_fact","scope":"shipping","activation":{"intents":["shipping"],"keywords":[],"product_id":null,"scopes":["shipping"]},"content":"انقل سياسة الشحن المسجلة","target_capability":"G15.store_context"}, {“title”:"x","card_type":"unknown"}]}',
      "تعليمات الشحن",
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: "قاعدة الشحن",
      target_capability: "G15.store_context",
    });
  });
});

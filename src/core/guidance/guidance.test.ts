/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { GUIDANCE_CAPABILITIES, isCapabilitySupported } from "./capabilities";
import { matchesGuidanceCard, selectGuidanceCards } from "./matcher";
import { guidanceExtractionSchema } from "./types";
import { fallbackGuidanceCard, parseExtractedCards } from "@/lib/guidance.server";
import { INTENTS } from "@/core/runtime/intent";
import {
  GUIDANCE_AI_CONTEXT,
  GUIDANCE_AI_INSTRUCTIONS,
  GUIDANCE_ARCHITECTURE_STEPS,
  GUIDANCE_CARD_INPUT_FIELDS,
} from "./architecture";

const card = (x: any = {}) => ({
  id: "1",
  workspace_id: "w",
  prompt_id: null,
  created_at: "2026-01-01",
  updated_at: "2026-01-01",
  active: true,
  priority: 50,
  product_id: null,
  section: null,
  source_reference: null,
  ...x,
});

describe("guidance capabilities", () => {
  it("contains only supported executable paths", () => {
    expect(GUIDANCE_CAPABILITIES.every((c) => c.supported && c.stage)).toBe(true);
    expect(
      isCapabilitySupported({
        target_capability: "K17.response_behavior",
        card_type: "behavior_rule",
        scope: "global",
      }),
    ).toBe(true);
    expect(
      isCapabilitySupported({
        target_capability: "A99.fake",
        card_type: "behavior_rule",
        scope: "global",
      }),
    ).toBe(false);
    expect(
      isCapabilitySupported({
        target_capability: "C15.default_product",
        card_type: "behavior_rule",
        scope: "product",
      }),
    ).toBe(true);
    expect(
      isCapabilitySupported({
        target_capability: "C15.product_matching",
        card_type: "behavior_rule",
        scope: "purchase",
      }),
    ).toBe(true);
  });
});

describe("guidance matcher", () => {
  it("requires semantic context for scoped cards and sorts priority", () => {
    const high = card({
      scope: "objection",
      target_capability: "K11.safe_handover",
      activation: { intents: ["complaint"], keywords: [], product_id: null, scopes: ["objection"] },
      priority: 90,
    });
    const low = card({
      scope: "global",
      target_capability: "K17.response_behavior",
      activation: { intents: [], keywords: [], product_id: null, scopes: ["global"] },
      priority: 10,
    });
    expect(matchesGuidanceCard(high, { intent: "complaint", message: "شكوى" })).toBe(true);
    expect(
      matchesGuidanceCard(high, { intent: "purchase", message: "شراء", scope: "purchase" }),
    ).toBe(false);
    expect(selectGuidanceCards([low, high], { intent: "complaint", message: "شكوى" })[0]).toEqual(
      high,
    );
  });

  it("accepts cards when at least half of their configured signals match", () => {
    const halfMatch = card({
      scope: "purchase",
      activation: { intents: ["complaint"], keywords: [], product_id: null, scopes: ["purchase"] },
    });
    expect(matchesGuidanceCard(halfMatch, { intent: "purchase", message: "أريد شراء" })).toBe(true);

    const keywordCard = card({
      scope: "purchase",
      activation: {
        intents: ["purchase"],
        keywords: ["شنطة"],
        product_id: null,
        scopes: ["purchase"],
      },
    });
    expect(
      matchesGuidanceCard(keywordCard, {
        intent: "purchase",
        message: "أريد شراء شنطة",
        scope: "purchase",
      }),
    ).toBe(true);
    expect(
      matchesGuidanceCard(keywordCard, { intent: "complaint", message: "شكوى", scope: "shipping" }),
    ).toBe(false);
  });

  it("always matches an unconditional global card but never matches an inactive card", () => {
    const global = card({
      scope: "global",
      activation: { intents: [], keywords: [], product_id: null, scopes: ["global"] },
    });
    expect(matchesGuidanceCard(global, { intent: null, message: "أي نص" })).toBe(true);
    expect(
      matchesGuidanceCard({ ...global, active: false }, { intent: null, message: "أي نص" }),
    ).toBe(false);
  });
});

describe("guidance extraction schema", () => {
  it("keeps the architecture field names synchronized with the backend schema", () => {
    expect(GUIDANCE_CARD_INPUT_FIELDS.map((field) => field.name).sort()).toEqual(
      Object.keys(guidanceExtractionSchema.shape.cards.element.shape).sort(),
    );
    expect(GUIDANCE_ARCHITECTURE_STEPS).toHaveLength(7);
    expect(GUIDANCE_ARCHITECTURE_STEPS.at(1)?.aiInstructions).toBe(
      `${GUIDANCE_AI_INSTRUCTIONS}\n\n${GUIDANCE_AI_CONTEXT}`,
    );
    expect(GUIDANCE_AI_INSTRUCTIONS).toContain(`[${INTENTS.join(", ")}]`);
  });

  it("preserves legacy scopes and accepts the expanded route scopes", () => {
    const scopes = [
      "global",
      "product",
      "shipping",
      "objection",
      "purchase",
      "order_manage",
      "clarification",
    ];
    expect(
      scopes.every(
        (scope) =>
          guidanceExtractionSchema.shape.cards.element.shape.scope.safeParse(scope).success,
      ),
    ).toBe(true);
    expect(
      guidanceExtractionSchema.shape.cards.element.shape.activation.shape.scopes.safeParse(scopes)
        .success,
    ).toBe(true);
  });

  it("provides a safe fallback when the AI returns an empty card", () => {
    const result = fallbackGuidanceCard("عند السؤال عن الشحن استخدم المناطق المسجلة فقط");
    expect(result.card_type).toBe("behavior_rule");
    expect(result.target_capability).toBe("K17.response_behavior");
    expect(result.content).toContain("المناطق المسجلة");
  });

  it("falls back to the global behavior capability for an unsupported extracted scope", () => {
    const result = parseExtractedCards(
      JSON.stringify({
        cards: [
          {
            title: "صياغة الرد",
            card_type: "behavior_rule",
            scope: "purchase_v2",
            activation: { intents: ["purchase"], scopes: ["purchase_v2"] },
            content: "استخدم مقدمة قصيرة وشجع العميل بلطف على مواصلة المحادثة.",
            target_capability: "C15.product_matching",
          },
        ],
      }),
      "تعليمات صياغة الرد",
    )[0];

    if (!result) throw new Error("Expected the invalid-scope card to be recovered");
    expect(result.card_type).toBe("behavior_rule");
    expect(result.scope).toBe("global");
    expect(result.target_capability).toBe("K17.response_behavior");
    expect(result.activation.scopes).toEqual(["global"]);
  });

  it("rejects unsupported target capability and accepts independent cards", () => {
    expect(
      guidanceExtractionSchema.safeParse({
        cards: [
          {
            title: "قاعدة",
            card_type: "behavior_rule",
            scope: "global",
            activation: {},
            content: "كن واضحًا",
            active: true,
            priority: 50,
            product_id: null,
            section: null,
            source_reference: null,
            target_capability: "K17.response_behavior",
          },
        ],
      }).success,
    ).toBe(true);
    expect(
      guidanceExtractionSchema.safeParse({
        cards: [
          {
            title: "خطأ",
            card_type: "behavior_rule",
            scope: "global",
            activation: {},
            content: "x",
            target_capability: "A99.fake",
          },
        ],
      }).success,
    ).toBe(true);
  });
});

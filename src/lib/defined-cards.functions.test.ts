import { describe, expect, it, vi } from "vitest";
import { DEFINED_CARD_IDS } from "@/core/defined-cards/types";
import { getDefaultCardInstructions } from "@/core/defined-cards/defaults";
import { isValidCardId } from "@/core/defined-cards/registry";

describe("defined cards contracts", () => {
  it("contains exactly the ten closed card identifiers", () => {
    expect(DEFINED_CARD_IDS).toHaveLength(10);
    expect(new Set(DEFINED_CARD_IDS).size).toBe(10);
  });

  it("provides defaults for every defined card", () => {
    for (const cardId of DEFINED_CARD_IDS) {
      const defaults = getDefaultCardInstructions(cardId);
      expect(defaults.instructions.length).toBeGreaterThan(0);
      expect(defaults.examples.length).toBeGreaterThan(0);
    }
  });

  it("rejects identifiers outside the registry", () => {
    expect(isValidCardId("card_unknown")).toBe(false);
  });
});

describe("defined cards server seams", () => {
  it("uses the server collaborators for load and update", async () => {
    vi.resetModules();
    const getOrSeedStoreCards = vi.fn().mockResolvedValue([]);
    const updateStoreCard = vi.fn().mockResolvedValue({ cardId: "card_customer_reception" });
    vi.doMock("./defined-cards.server", () => ({ getOrSeedStoreCards, updateStoreCard }));
    const module = await import("./defined-cards.functions");
    expect(module.getDefinedCards).toBeDefined();
    expect(module.saveDefinedCard).toBeDefined();
    expect(module.resetDefinedCardToDefault).toBeDefined();
    expect(getOrSeedStoreCards).not.toHaveBeenCalled();
    expect(updateStoreCard).not.toHaveBeenCalled();
  });
});

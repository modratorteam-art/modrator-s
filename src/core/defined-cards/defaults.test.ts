import { describe, expect, it } from "vitest";
import { DEFINED_CARD_IDS } from "./types";
import { getAllDefaultCardInstructions, getDefaultCardInstructions } from "./defaults";

describe("default defined-card instructions", () => {
  it("provides usable Egyptian Arabic instructions for all ten cards", () => {
    const defaults = getAllDefaultCardInstructions();
    expect(Object.keys(defaults)).toHaveLength(10);
    expect(Object.keys(defaults).sort()).toEqual([...DEFINED_CARD_IDS].sort());
    for (const cardId of DEFINED_CARD_IDS) {
      expect(defaults[cardId].instructions.trim().length, cardId).toBeGreaterThan(20);
      expect(defaults[cardId].examples.length, cardId).toBeGreaterThan(0);
    }
  });

  it("returns fresh example arrays so callers cannot mutate shared defaults", () => {
    const first = getDefaultCardInstructions("card_customer_reception");
    first.examples.push("modified");
    expect(getDefaultCardInstructions("card_customer_reception").examples).not.toContain("modified");
  });
});

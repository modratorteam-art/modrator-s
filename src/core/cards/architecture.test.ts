import { describe, expect, it } from "vitest";
import { CARD_PROCESSING_STAGES } from "./architecture";

describe("card architecture matches the existing processing stages", () => {
  it("keeps all seven stages in processing order", () => {
    expect(CARD_PROCESSING_STAGES.map((stage) => stage.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("only enables prompt editing for AI stages 2, 3, 5 and 7", () => {
    expect(CARD_PROCESSING_STAGES.filter((stage) => stage.ai).map((stage) => stage.n)).toEqual([2, 3, 5, 7]);
  });
  it("does not introduce replacement prompts for owner instructions", () => {
    expect(CARD_PROCESSING_STAGES.some((stage) => "defaultPrompt" in stage)).toBe(false);
  });
});
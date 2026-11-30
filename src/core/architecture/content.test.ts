import { describe, expect, it } from "vitest";
import { DEFAULT_INSTRUCTIONS, nodeContent } from "./content";
import { SEED_NODES } from "./seed";

const filled = (v: unknown) => typeof v === "string" ? v.trim().length > 0 : !!v && typeof v === "object" && Object.keys(v).length > 0;

describe("architecture node content", () => {
  it("covers all 89 nodes", () => expect(SEED_NODES.length).toBe(89));
  it("gives every node a philosophy, description, input and output format", () => {
    for (const n of SEED_NODES) {
      const c = nodeContent(n);
      for (const k of ["philosophy", "description", "input_format", "output_format"] as const) expect(filled(c[k]), `${n.code}.${k}`).toBe(true);
    }
  });
  it("gives every AI node an objective and instructions", () => {
    for (const n of SEED_NODES.filter((x) => x.exec === "AI")) {
      const c = nodeContent(n);
      expect(filled(c.ai_objective), `${n.code}.ai_objective`).toBe(true);
      expect(filled(c.ai_instructions), `${n.code}.ai_instructions`).toBe(true);
    }
  });
  it("seeds the three executed nodes with the built-in instructions", () => {
    for (const code of ["A02", "F03", "K17"] as const) {
      const n = SEED_NODES.find((x) => x.code === code)!;
      expect(nodeContent(n).ai_instructions).toBe(DEFAULT_INSTRUCTIONS[code]);
    }
  });
});

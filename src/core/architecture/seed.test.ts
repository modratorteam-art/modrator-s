import { describe, expect, it } from "vitest";
import { SEED_CONNECTIONS, SEED_FIELDS, SEED_LINES, SEED_NODES, SEED_PATHS, SEED_SOURCES, SEED_STAGES } from "./seed";

const range = (p: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${p}${String(a + i).padStart(2, "0")}`);
const nodeCodes = new Set(SEED_NODES.map((n) => n.code));
const has = (from: string, to: string) => SEED_CONNECTIONS.some((c) => c.from === from && c.to === to);

describe("architecture seed", () => {
  it("has stages A..U", () => expect(SEED_STAGES.map((s) => s.code)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "K", "U"]));
  it("has paths B01-B04 under B", () => {
    expect(SEED_PATHS.map((p) => p.code)).toEqual(range("B", 1, 4));
    expect(SEED_PATHS.every((p) => p.stage === "B")).toBe(true);
  });
  it("has the six lines as lines, not nodes", () => {
    expect(SEED_LINES.map((l) => l.code)).toEqual(["C02", "C10", "C14", "D02", "D07", "D12"]);
    for (const l of SEED_LINES) expect(nodeCodes.has(l.code)).toBe(false);
  });
  it("has data fields C22-C34 as fields, not nodes, linked to G13/G14", () => {
    expect(SEED_FIELDS.map((f) => f.code)).toEqual(range("C", 22, 34));
    for (const f of SEED_FIELDS) {
      expect(nodeCodes.has(f.code)).toBe(false);
      expect(f.source).toBe(Number(f.code.slice(1)) <= 27 ? "G13" : "G14");
    }
  });
  it("has every required node", () => {
    const req = [...range("A", 1, 3), "C01", ...range("C", 3, 9), ...range("C", 11, 13), ...range("C", 15, 21), "D01", ...range("D", 3, 6), ...range("D", 8, 11),
      ...range("D", 13, 15), ...range("E", 1, 4), ...range("F", 1, 3), ...range("G", 1, 10), ...range("H", 1, 10), ...range("K", 1, 17), ...range("U", 1, 12)];
    for (const c of req) expect(nodeCodes.has(c), c).toBe(true);
    expect(new Set(SEED_NODES.map((n) => n.code)).size).toBe(SEED_NODES.length);
  });
  it("has sources G11-G18 not as nodes", () => {
    expect(SEED_SOURCES.map((s) => s.code)).toEqual(range("G", 11, 18));
    for (const s of SEED_SOURCES) expect(nodeCodes.has(s.code)).toBe(false);
  });
  it("keeps K06 and K16 separate, both feeding K17", () => {
    expect(has("K06", "K16") || has("K16", "K06")).toBe(false);
    expect(has("K04", "K06") && has("K06", "K17") && has("K16", "K17")).toBe(true);
    for (const r of ["K12", "K13", "K14", "K15"]) { expect(has(r, "K16")).toBe(true); expect(has(r, "K06")).toBe(false); }
  });
  it("links E and F directly to K01, skipping G and H", () => {
    expect(has("E04", "K01") && has("F03", "K01")).toBe(true);
    for (const c of SEED_CONNECTIONS) if (/^[EF]/.test(c.from)) expect(/^[GH]/.test(c.to)).toBe(false);
  });
  it("only connects existing nodes", () => {
    for (const c of SEED_CONNECTIONS) { expect(nodeCodes.has(c.from), c.from).toBe(true); expect(nodeCodes.has(c.to), c.to).toBe(true); }
  });
});

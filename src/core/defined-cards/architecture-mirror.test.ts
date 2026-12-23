import { describe, expect, it } from "vitest";
import { ASSISTANT_EXTRACTION_PROMPT } from "./assistant";
import { ARCHITECTURE_GROUPS, ARCHITECTURE_NODES } from "./architecture-mirror";
import { buildClassifierInstructions, buildPlannerInstructions, buildDecisionInstructions, buildDraftBaseInstructions, DRAFT_RULES } from "./prompts";
import { FACTS_GUARD } from "@/core/runtime/instructions";

describe("architecture mirror", () => {
  it("contains unique nodes connected to known groups", () => {
    const ids = ARCHITECTURE_NODES.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(ARCHITECTURE_GROUPS.map((group) => group.id));
    expect(ARCHITECTURE_NODES.every((node) => groups.has(node.group))).toBe(true);
  });

  it("gives every AI node a valid prompt source and keeps exactly I01, R02, A02 as AI", () => {
    const aiNodes = ARCHITECTURE_NODES.filter((node) => node.kind === "ai");
    expect(aiNodes.map((node) => node.id).sort()).toEqual(["A02", "D01", "I01", "P00", "R02"]);
    expect(
      aiNodes.every((node) => ["classifier", "planner", "decision", "drafter", "assistant"].includes(node.promptSource ?? "")),
    ).toBe(true);
    expect(aiNodes.find((node) => node.id === "I01")?.promptSource).toBe("classifier");
    expect(aiNodes.find((node) => node.id === "P00")?.promptSource).toBe("planner");
    expect(aiNodes.find((node) => node.id === "D01")?.promptSource).toBe("decision");
    expect(aiNodes.find((node) => node.id === "R02")?.promptSource).toBe("drafter");
    expect(aiNodes.find((node) => node.id === "A02")?.promptSource).toBe("assistant");
  });

  it("removes semantic code nodes and keeps the safety guards", () => {
    const ids = new Set(ARCHITECTURE_NODES.map((node) => node.id));
    for (const removed of ["I06", "I07", "I08", "I09", "D02", "D04", "D05"]) {
      expect(ids.has(removed)).toBe(false);
    }
    for (const kept of [
      "G01", "G02", "G03", "G04", "G05", "G06",
      "C01", "C02", "C03",
      "I01", "I02", "I03", "I04", "I05", "I10", "I11", "I12",
      "P00", "P00G", "P01", "P02", "P03", "P04", "P05", "P06", "P07",
      "D01", "D01G", "D03",
      "E01", "E02", "E03", "E04", "E05", "E06",
      "R01", "R02", "R03", "R04", "R05", "R06",
      "S01", "S02", "S03", "S04",
      "A01", "A02", "A03", "A04",
    ]) {
      expect(ids.has(kept)).toBe(true);
    }
    expect(ARCHITECTURE_NODES.length).toBeGreaterThanOrEqual(36);
    expect(new Set(ARCHITECTURE_NODES.map((node) => node.order)).size).toBe(ARCHITECTURE_NODES.length);
    expect(ARCHITECTURE_NODES.map((node) => node.order)).toEqual(ARCHITECTURE_NODES.map((_, index) => index + 1));
    expect(ARCHITECTURE_NODES.every((node) => node.inputsAr.length >= 1 && node.outputsAr.length >= 1)).toBe(true);
  });

  it("reads non-empty live prompt sources", () => {
    const classifierPrompt = buildClassifierInstructions(
      [{ id: "p1", name: "منتج تجريبي" }],
      "رحب بالعميل بلطف",
    );
    expect(classifierPrompt).toContain("p1");
    expect(classifierPrompt).toContain("رحب بالعميل بلطف");
    expect(buildPlannerInstructions({ primaryIntent: "purchase_intent", primaryCardNameAr: "شراء", primaryCardInstructions: "تعليمات", helperCards: [] })).toContain("requestedData");
    expect(buildDecisionInstructions()).toContain("commit_order_request");
    expect(buildDraftBaseInstructions()).toBeTruthy();
    expect(buildDraftBaseInstructions()).toContain(FACTS_GUARD);
    expect(ASSISTANT_EXTRACTION_PROMPT).toBeTruthy();
    expect(FACTS_GUARD).toBeTruthy();
    expect(DRAFT_RULES).toContain("orderState");
  });
});

import { describe, expect, it } from "vitest";
import { ASSISTANT_EXTRACTION_PROMPT } from "./assistant";
import { ARCHITECTURE_GROUPS, ARCHITECTURE_NODES } from "./architecture-mirror";
import { buildClassifierInstructions, buildDraftBaseInstructions, DRAFT_RULES } from "./prompts";
import { FACTS_GUARD } from "@/core/runtime/instructions";

describe("architecture mirror", () => {
  it("contains unique nodes connected to known groups", () => {
    const ids = ARCHITECTURE_NODES.map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(ARCHITECTURE_GROUPS.map((group) => group.id));
    expect(ARCHITECTURE_NODES.every((node) => groups.has(node.group))).toBe(true);
  });

  it("gives every AI node a valid prompt source", () => {
    expect(
      ARCHITECTURE_NODES.filter((node) => node.kind === "ai").every((node) =>
        ["classifier", "drafter", "assistant"].includes(node.promptSource ?? ""),
      ),
    ).toBe(true);
  });

  it("reads non-empty live prompt sources", () => {
    expect(buildClassifierInstructions(["منتج تجريبي"])).toBeTruthy();
    expect(buildDraftBaseInstructions("ودود")).toBeTruthy();
    expect(ASSISTANT_EXTRACTION_PROMPT).toBeTruthy();
    expect(FACTS_GUARD).toBeTruthy();
    expect(DRAFT_RULES).toBeTruthy();
  });
});

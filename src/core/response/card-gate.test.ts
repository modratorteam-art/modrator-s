import { describe, expect, it } from "vitest";
import { parseCardChecks } from "./card-gate";

describe("writer card checks", () => {
  it("only checks for cards the writer was given are kept", () => {
    expect(parseCardChecks([{ card: "guidance:g1", applies: true }, { card: "foreign" }, "x"], ["g1"]).map((c) => c.card)).toEqual(["g1"]);
  });
});

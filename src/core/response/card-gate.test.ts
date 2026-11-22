import { describe, expect, it } from "vitest";
import { parseCardChecks, unmetCardPreconditions } from "./card-gate";

const price = { card: "g1", applies: true, precondition: "معرفة هل العميل جملة أم قطاعي", satisfied: true, evidence: "" };

describe("owner-rule gate before facts", () => {
  it("'السعر كام' without a stated purchase type: the price card's precondition is unmet", () => {
    expect(unmetCardPreconditions([price], ["السعر كام"])).toEqual(["معرفة هل العميل جملة أم قطاعي"]);
  });
  it("a claimed 'satisfied' with evidence the customer never wrote is still unmet", () => {
    expect(unmetCardPreconditions([{ ...price, evidence: "جملة" }], ["السعر كلم"])).toHaveLength(1);
  });
  it("the customer's own words satisfy it, even from earlier messages", () => {
    expect(unmetCardPreconditions([{ ...price, evidence: "عايز جمله" }], ["السعر كام", "انا عايز جملة"])).toEqual([]);
  });
  it("cards that do not apply or have no precondition never gate", () => {
    expect(unmetCardPreconditions([{ ...price, applies: false }, { ...price, card: "g2", precondition: "" }, { ...price, card: "g3", precondition: "Arabic or empty" }], ["السعر كام"])).toEqual([]);
  });
  it("only checks for cards the writer was given are kept", () => {
    expect(parseCardChecks([{ card: "guidance:g1", applies: true }, { card: "foreign" }, "x"], ["g1"]).map((c) => c.card)).toEqual(["g1"]);
  });
});

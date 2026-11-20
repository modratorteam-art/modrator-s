import { describe, it, expect } from "vitest";
import { generateFieldKey, validateFieldDef, FIELD_SCOPES } from "./fields";

describe("generated field keys", () => {
  it("are always valid so the user never types one", () => {
    for (let i = 0; i < 200; i++) expect(validateFieldDef({ key: generateFieldKey(), label: "الخامة", scope: "item", data_type: "text" })).toBeNull();
  });
  it("differ between fields", () => {
    expect(new Set(Array.from({ length: 500 }, () => generateFieldKey())).size).toBe(500);
  });
  it("every form in the system accepts custom fields", () => {
    expect(FIELD_SCOPES).toEqual(["item", "variant", "customer", "order", "guidance", "offer", "faq"]);
  });
});

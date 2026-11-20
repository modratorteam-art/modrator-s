import { describe, expect, it } from "vitest";
import { normalizeFieldValue, validateFieldDef } from "./fields";

describe("data field definitions", () => {
  it("accepts a valid field", () => expect(validateFieldDef({ key: "material", label: "الخامة", scope: "item", data_type: "text" })).toBeNull());
  it("rejects arabic or uppercase keys", () => {
    expect(validateFieldDef({ key: "خامة", label: "الخامة", scope: "item", data_type: "text" })).not.toBeNull();
    expect(validateFieldDef({ key: "Material", label: "الخامة", scope: "item", data_type: "text" })).not.toBeNull();
  });
  it("rejects unknown scope", () => expect(validateFieldDef({ key: "x_1", label: "خانة", scope: "booking_x", data_type: "text" })).toBe("نطاق الخانة غير صالح"));
  it("rejects unknown type", () => expect(validateFieldDef({ key: "x_1", label: "خانة", scope: "variant", data_type: "json" })).toBe("نوع الخانة غير صالح"));
  it("requires a label", () => expect(validateFieldDef({ key: "x_1", label: " ", scope: "offer", data_type: "text" })).toBe("اسم الخانة مطلوب"));
});

describe("field values", () => {
  it("normalizes numbers", () => expect(normalizeFieldValue("number", "1,250")).toEqual({ ok: true, value: "1250" }));
  it("rejects negative money", () => expect(normalizeFieldValue("money", "-5").ok).toBe(false));
  it("rejects non-numeric", () => expect(normalizeFieldValue("number", "abc").ok).toBe(false));
  it("maps arabic yes/no", () => { expect(normalizeFieldValue("boolean", "نعم")).toEqual({ ok: true, value: "true" }); expect(normalizeFieldValue("boolean", "لا")).toEqual({ ok: true, value: "false" }); });
  it("validates dates", () => { expect(normalizeFieldValue("date", "2026-11-19").ok).toBe(true); expect(normalizeFieldValue("date", "19/11/2026").ok).toBe(false); });
  it("splits lists on arabic and latin commas", () => expect(normalizeFieldValue("list", "أحمر، أزرق ,أخضر")).toEqual({ ok: true, value: "أحمر, أزرق, أخضر" }));
  it("rejects empty", () => expect(normalizeFieldValue("text", "  ").ok).toBe(false));
});

import { describe, expect, it } from "vitest";
import { extractJson } from "./json";

describe("extractJson", () => {
  it("ignores text after the JSON that contains braces", () => {
    expect(extractJson('{"reply":"تمام","missing":[]}\nملاحظة: {غير مهم}')).toEqual({ reply: "تمام", missing: [] });
  });
  it("keeps braces inside strings", () => {
    expect(extractJson('```json\n{"reply":"a } b"}\n```')).toEqual({ reply: "a } b" });
  });
  it("takes the first object when the model returns two", () => {
    expect(extractJson('{"a":1}{"a":2}')).toEqual({ a: 1 });
  });
  it("tolerates trailing commas", () => {
    expect(extractJson('{"a":[1,2,],}')).toEqual({ a: [1, 2] });
  });
  it("throws when there is no JSON", () => {
    expect(() => extractJson("لا يوجد")).toThrow();
  });
});

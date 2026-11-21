import { describe, it, expect, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { diffFields } from "./knowledge-review";

describe("diffFields", () => {
  it("lists only changed fields", () => {
    expect(diffFields({ a: "1", b: "x" }, { a: "1", b: "y" })).toEqual([{ key: "b", before: "x", after: "y" }]);
  });
  it("treats a new record as all fields changed", () => {
    expect(diffFields(null, { title: "شحن" })).toEqual([{ key: "title", before: "", after: "شحن" }]);
  });
});

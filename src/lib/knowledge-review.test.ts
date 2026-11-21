import { describe, it, expect, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { diffFields, proposalView } from "./knowledge-review";

describe("diffFields", () => {
  it("lists only changed fields", () => {
    expect(diffFields({ a: "1", b: "x" }, { a: "1", b: "y" })).toEqual([{ key: "b", before: "x", after: "y" }]);
  });
  it("treats a new record as all fields changed", () => {
    expect(diffFields(null, { title: "شحن" })).toEqual([{ key: "title", before: "", after: "شحن" }]);
  });

  it("merge: lists merged content and archived ids", () => {
    const pl = { description: "الشحن والتوصيل 3 أيام", merge_ids: ["b"] };
    expect(diffFields({ description: "الشحن 3 أيام" }, pl).map((d) => d.key)).toEqual(["description", "merge_ids"]);
    expect(proposalView({ action_type: "merge", proposed_payload: pl, base_snapshot: null, target_record_id: "a" })).toEqual({ kind: "merge", targetId: "a", mergeIds: ["b"], merged: [{ key: "description", value: "الشحن والتوصيل 3 أيام" }] });
  });
  it("split: every part is shown separately", () => {
    const pl = { parts: [{ title: "الشحن", description: "3 أيام" }, { title: "الاسترجاع", description: "14 يوم", purpose: "فصل" }] };
    expect(diffFields(null, pl)[0]!.key).toBe("parts");
    const v = proposalView({ action_type: "split", proposed_payload: pl, base_snapshot: null });
    expect(v.kind === "split" && v.parts).toEqual([{ title: "الشحن", description: "3 أيام", purpose: "" }, { title: "الاسترجاع", description: "14 يوم", purpose: "فصل" }]);
  });
  it("schema_change: rename keeps the original scope; create gets a generated key", () => {
    expect(diffFields({ label: "اللون" }, { label: "اللون المتاح" })).toEqual([{ key: "label", before: "اللون", after: "اللون المتاح" }]);
    expect(proposalView({ action_type: "schema_change", proposed_payload: { label: "اللون المتاح", scope: "order" }, base_snapshot: { label: "اللون", scope: "item" }, target_record_id: "f1" })).toMatchObject({ mode: "rename", field_name: "اللون المتاح", scope: "item" });
    expect(proposalView({ action_type: "schema_change", proposed_payload: { label: "الخامة", scope: "item" }, base_snapshot: null })).toMatchObject({ mode: "create", field_key: "يُولَّد تلقائيًا" });
  });
});

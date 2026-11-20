import { describe, it, expect } from "vitest";
import { runApproval, type ApprovalPorts, type FieldRef, type Target } from "@/core/learning/approval";

function world(fields: FieldRef[], verdict: unknown) {
  const s = { fields: [...fields], values: new Map<string, string>(), delivered: [] as string[], conv: { status: "needs_human", auto_reply_paused: true }, draft: { body: "", status: "draft", mode: "held" } };
  const ports: ApprovalPorts = {
    async load() { return { question: "حجمها؟", conversationId: "c1", customerId: "cu", orderId: null, itemName: "شنطة", attribute: "الحجم" }; },
    async fields() { return s.fields; },
    async judgeField() { return verdict; },
    async createField(d) { expect(d.field_key).toMatch(/\S/); const id = `f${s.fields.length + 1}`; s.fields.push({ id, label: d.label, scope: d.scope, active: true, data_type: d.data_type }); return id; },
    async existing(t: Target) { return t.kind === "field_value" ? s.values.get(`${t.ownerId}:${t.fieldId}`) ?? null : null; },
    async save(t: Target, v) { if (t.kind === "field_value") s.values.set(`${t.ownerId}:${t.fieldId}`, v); },
    async deliver(id, body) { s.draft = { body, status: "approved", mode: "human" }; s.delivered.push(id); return { status: "sent" }; },
    async resume() { s.conv = { status: "open", auto_reply_paused: false }; },
  };
  return { s, ports };
}
const input = { draftId: "d1", section: "product" as const, title: "", body: "30 × 40 سم", itemId: "i1", conditions: "للمنتج الحالي فقط" };

describe("learning approval pipeline", () => {
  it("existing field: saves value, delivers reply, resumes auto replies", async () => {
    const { s, ports } = world([{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }], null);
    const r = await runApproval(ports, input);
    expect(r.status).toBe("done");
    expect(s.values.get("i1:f1")).toBe("30 × 40 سم");
    expect(s.delivered).toEqual(["d1"]); expect(s.draft.body).toBe("30 × 40 سم");
    expect(s.conv).toEqual({ status: "open", auto_reply_paused: false });
  });
  it("missing field: AI detects attribute, creates field, links value, delivers, reopens", async () => {
    const { s, ports } = world([], { action: "create", label: "الحجم", data_type: "text", value: "30 × 40 سم" });
    const r = await runApproval(ports, input);
    expect(r.status === "done" && r.fieldCreated?.label).toBe("الحجم");
    expect(s.fields).toHaveLength(1);
    expect(s.values.get("i1:f1")).toBe("30 × 40 سم");
    expect(s.delivered).toEqual(["d1"]);
    expect(s.conv.auto_reply_paused).toBe(false); expect(s.conv.status).toBe("open");
  });
});

import { withOwnerRules } from "@/core/learning/approval";
describe("owner-written rules", () => {
  it("saves the answer alone when no conditions are written", () => {
    expect(withOwnerRules("الاسترجاع خلال 14 يوم", "", null)).toBe("الاسترجاع خلال 14 يوم");
  });
  it("saves conditions and resolution with the knowledge text", () => {
    expect(withOwnerRules("الاسترجاع خلال 14 يوم", "غير مستعمل", "الجديد يلغي القديم")).toBe("الاسترجاع خلال 14 يوم\nضوابط التفعيل: غير مستعمل\nفك التعارض: الجديد يلغي القديم");
  });
});

import { guidanceCardFor } from "@/core/learning/approval";
describe("approval also creates a guidance card", () => {
  it("builds the card from the approval form", () => {
    const g = guidanceCardFor({ draftId: "d", section: "general", title: "سياسة الاسترجاع", body: "خلال 14 يوم", conditions: "غير مستعمل", resolution: "الجديد يلغي القديم", dontText: "لا تعد باسترداد نقدي", itemIds: ["a"], itemId: "b" }, "q");
    expect(g).toEqual({ title: "سياسة الاسترجاع", description: "خلال 14 يوم\nضوابط التفعيل: غير مستعمل", item_ids: ["a", "b"], dont_text: "لا تعد باسترداد نقدي", resolve_text: "الجديد يلغي القديم" });
  });
});

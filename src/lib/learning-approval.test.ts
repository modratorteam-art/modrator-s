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
    async phrase(a) { return `رد بشري: ${a.instruction}`; },
    async resume() { s.conv = { status: "open", auto_reply_paused: false }; },
  };
  return { s, ports };
}
const input = { draftId: "d1", section: "product" as const, title: "", body: "30 × 40 سم", itemId: "i1", conditions: "للمنتج الحالي فقط" };

describe("learning approval pipeline", () => {
  it("never sends the owner's text raw when AI phrasing fails", async () => {
    const { s, ports } = world([{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }], null);
    ports.phrase = async () => null;
    const r = await runApproval(ports, input);
    expect(s.delivered).toEqual([]);
    expect(r.status === "done" && r.delivered).toBe(false);
  });
  it("existing field: saves value, delivers reply, resumes auto replies", async () => {
    const { s, ports } = world([{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }], null);
    const r = await runApproval(ports, input);
    expect(r.status).toBe("done");
    expect(s.values.get("i1:f1")).toBe("30 × 40 سم");
    expect(s.delivered).toEqual(["d1"]); expect(s.draft.body).toBe("رد بشري: 30 × 40 سم");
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
    expect(g).toEqual({ title: "سياسة الاسترجاع", description: "خلال 14 يوم\nضوابط التفعيل: غير مستعمل", item_ids: ["a", "b"], dont_text: "لا تعد باسترداد نقدي", resolve_text: "الجديد يلغي القديم", do_media: [] });
  });
});

import { runReuse, type CardContent, type CardEdits } from "@/core/learning/approval";
describe("picking an existing card title: approve as-is or edited, same card updated, never copied", () => {
  const card: CardContent = { id: "g1", description: "رحّب بالعميل بنفس التحية", resolve_text: null, dont_text: "لا تطل", item_ids: [], do_media: [], dont_media: [] };
  function reuseWorld() {
    const { s, ports } = world([], null);
    const updates: { id: string; patch: CardEdits }[] = [];
    let created = 0;
    let stored = { ...card };
    ports.loadCard = async (id) => (id === stored.id ? stored : null);
    ports.updateCard = async (id, patch) => { updates.push({ id, patch }); stored = { ...stored, ...patch, do_media: patch.do_media ?? stored.do_media }; };
    ports.createGuidanceCard = async () => { created++; return "new"; };
    return { s, ports, updates, created: () => created, stored: () => stored };
  }
  it("approving unchanged: no update, no new card, AI phrases the card and it is sent", async () => {
    const w = reuseWorld();
    const r = await runReuse(w.ports, { draftId: "d1", cardId: "g1", edits: { description: card.description, dont_text: "لا تطل", item_ids: [] } });
    expect(w.updates).toEqual([]);
    expect(w.created()).toBe(0);
    expect(w.s.delivered).toEqual(["d1"]);
    expect(w.s.draft.body).toContain("رحّب بالعميل بنفس التحية");
    expect(r.status === "done" && r.guidanceCardId).toBe("g1");
  });
  it("approving edited: the same card is updated in place and the reply uses the new text", async () => {
    const w = reuseWorld();
    await runReuse(w.ports, { draftId: "d1", cardId: "g1", edits: { description: "رد التحية ثم اسأل عن طلبه", dont_text: "لا تطل", item_ids: ["i1"] } });
    expect(w.updates).toEqual([{ id: "g1", patch: { description: "رد التحية ثم اسأل عن طلبه", dont_text: "لا تطل", item_ids: ["i1"], do_media: [] } }]);
    expect(w.created()).toBe(0);
    expect(w.stored().id).toBe("g1");
    expect(w.s.draft.body).toContain("رد التحية ثم اسأل عن طلبه");
  });
  it("never sends anything when AI phrasing fails", async () => {
    const w = reuseWorld();
    w.ports.phrase = async () => null;
    const r = await runReuse(w.ports, { draftId: "d1", cardId: "g1" });
    expect(w.s.delivered).toEqual([]);
    expect(r.status === "done" && r.delivered).toBe(false);
  });
});

describe("reply supported by photos and voice", () => {
  const img = { kind: "image" as const, path: "ws/guidance/services/a.jpg", mime: "image/jpeg" };
  const voice = { kind: "audio" as const, path: "ws/guidance/services/v.webm", mime: "audio/webm" };
  it("new card: attached photo and voice are sent with the AI reply and saved on the card", async () => {
    const { ports } = world([{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }], null);
    let sent: unknown[] = []; let cardMedia: unknown[] = [];
    ports.deliver = async (_id, _b, atts) => { sent = atts; return { status: "sent" }; };
    ports.createGuidanceCard = async (c) => { cardMedia = c.do_media; return "g"; };
    await runApproval(ports, { ...input, media: [img, voice] });
    expect(sent).toEqual([img, voice]);
    expect(cardMedia).toEqual([img, voice]);
  });
  it("existing card: a voice added while editing updates the same card and goes out; 'don't' media never sends", async () => {
    const { ports } = world([], null);
    let sent: unknown[] = []; const updates: unknown[] = [];
    ports.loadCard = async () => ({ id: "g1", description: "رد", resolve_text: null, dont_text: "", item_ids: [], do_media: [img], dont_media: [img] });
    ports.updateCard = async (_id, p) => { updates.push(p.do_media); };
    ports.deliver = async (_id, _b, atts) => { sent = atts; return { status: "sent" }; };
    await runReuse(ports, { draftId: "d1", cardId: "g1", edits: { description: "رد", dont_text: "", item_ids: [], do_media: [img, voice] } });
    expect(updates).toEqual([[img, voice]]);
    expect(sent).toEqual([voice]);
  });
  it("rejects media from another workspace before anything is saved or sent", async () => {
    const { s, ports } = world([{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }], null);
    ports.checkMedia = async () => { throw new Error("مرفق من مساحة عمل أو نظام آخر"); };
    await expect(runApproval(ports, { ...input, media: [img] })).rejects.toThrow("مرفق");
    expect(s.values.size).toBe(0); expect(s.delivered).toEqual([]);
  });
});

import { planDelivery } from "@/core/learning/approval";
describe("approval checks the live chat before sending the old draft", () => {
  const f = [{ id: "f1", label: "الحجم", scope: "item", active: true, data_type: "text" }];
  it("owner replied manually after the question → old draft cancelled, nothing sent", async () => {
    const { s, ports } = world(f, null);
    const cancelled: string[] = []; const reprocessed: string[] = [];
    ports.timeline = async () => ({ questionId: "m1", questionAt: "2026-01-01T10:00:00Z", after: [{ id: "m2", direction: "outbound", body: "ردّي اليدوي", created_at: "2026-01-01T10:05:00Z" }] });
    ports.cancelDraft = async (id) => { cancelled.push(id); };
    ports.reprocess = async (_c, m) => { reprocessed.push(m.id); return { status: "sent" }; };
    const r = await runApproval(ports, input);
    expect(s.delivered).toEqual([]);
    expect(cancelled).toEqual(["d1"]);
    expect(reprocessed).toEqual([]);
    expect(r.status === "done" && r.plan).toBe("skip");
    expect(s.values.get("i1:f1")).toBe("30 × 40 سم");
  });
  it("customer wrote again → old draft cancelled and the latest message is answered with the new card", async () => {
    const { s, ports } = world(f, null);
    const order: string[] = [];
    ports.createGuidanceCard = async () => { order.push("card"); return "g1"; };
    ports.timeline = async () => ({ questionId: "m1", questionAt: "t", after: [{ id: "m3", direction: "inbound", body: "طيب والسعر؟", created_at: "t2" }] });
    ports.cancelDraft = async () => { order.push("cancel"); };
    ports.reprocess = async (_c, m) => { order.push(`reprocess:${m.id}`); return { status: "sent" }; };
    const r = await runApproval(ports, input);
    expect(order).toEqual(["card", "cancel", "reprocess:m3"]);
    expect(s.delivered).toEqual([]);
    expect(r.status === "done" && r.delivered).toBe(true);
  });
  it("nothing new in the chat → old draft cancelled, the real question re-evaluated by the engine", async () => {
    expect(planDelivery({ questionId: "m1", questionAt: "t", questionBody: "حجمها؟", after: [] }).action).toBe("reevaluate");
    const { s, ports } = world(f, null);
    const order: string[] = [];
    ports.timeline = async () => ({ questionId: "m1", questionAt: "t", questionBody: "حجمها؟", after: [] });
    ports.cancelDraft = async () => { order.push("cancel"); };
    ports.reprocess = async (_c, m, o) => { order.push(`reprocess:${m.id}:${o?.reuseIntent}`); return { status: "sent" }; };
    const r = await runApproval(ports, input);
    // Same question → the earlier intent analysis is kept and merged with the new card (no fresh analysis).
    expect(order).toEqual(["cancel", "reprocess:m1:true"]);
    expect(s.delivered).toEqual([]);
    expect(r.status === "done" && r.plan).toBe("reevaluate");
  });
  it("engine produces no valid reply → nothing is sent, old draft not used", async () => {
    const { s, ports } = world(f, null);
    ports.timeline = async () => ({ questionId: "m1", questionAt: "t", questionBody: "حجمها؟", after: [] });
    ports.cancelDraft = async () => {};
    ports.reprocess = async () => ({ status: "failed", error: "لم يُنتج المحرك ردًا جديدًا" });
    const r = await runApproval(ports, input);
    expect(s.delivered).toEqual([]);
    expect(r.status === "done" && r.delivered).toBe(false);
  });
});

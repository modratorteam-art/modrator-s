import { describe, it, expect } from "vitest";
import { runApproval, type ApprovalPorts, type Target } from "@/core/learning/approval";
import { actionMessage } from "@/core/orders/intake";
import { decideReply, handoffNoticeNode, isHandoffNotice } from "@/core/response";

function world(existing: string | null, verdict: { conflict: boolean; reason: string; existingText?: string; source?: string | null } | null) {
  const s = { saved: [] as string[], conflicts: [] as { reason?: string | undefined; source?: string | null | undefined }[], delivered: 0, resumed: false, judged: 0 };
  const ports: ApprovalPorts = {
    async load() { return { question: "سياسة الاسترجاع؟", conversationId: "c1", customerId: null, orderId: null, itemName: null, attribute: null }; },
    async fields() { return []; },
    async judgeField() { return null; },
    async createField() { return "f1"; },
    async existing(_t: Target) { return existing; },
    async save(_t, v) { s.saved.push(v); },
    async deliver() { s.delivered++; return { status: "sent" }; },
    async phrase(a) { return a.instruction; },
    async resume() { s.resumed = true; },
    async judgeConflict() { s.judged++; return verdict; },
    async recordConflict(_t, _e, _p, _c, reason, source) { s.conflicts.push({ reason, source }); },
  };
  return { s, ports };
}
const input = { draftId: "d1", section: "general" as const, title: "سياسة الاسترجاع", body: "الاسترجاع خلال 7 أيام" };

describe("learning card conflicts are decided by the AI", () => {
  it("AI finds a conflict → conflict alert + card recorded with the AI's reason, nothing saved or sent", async () => {
    const { s, ports } = world(null, { conflict: true, reason: "بطاقة الاسترجاع تقول 14 يوم", existingText: "الاسترجاع خلال 14 يوم", source: "guidance:g1" });
    const r = await runApproval(ports, input);
    expect(r.status).toBe("conflict");
    expect(s.conflicts).toEqual([{ reason: "بطاقة الاسترجاع تقول 14 يوم", source: "guidance:g1" }]);
    expect(s.saved).toEqual([]); expect(s.delivered).toBe(0);
  });
  it("different text but AI says no conflict → the usual approval completes (save, send, resume)", async () => {
    const { s, ports } = world("الاسترجاع متاح", { conflict: false, reason: "" });
    const r = await runApproval(ports, input);
    expect(r.status).toBe("done");
    expect(s.conflicts).toEqual([]); expect(s.saved).toHaveLength(1); expect(s.delivered).toBe(1); expect(s.resumed).toBe(true);
  });
  it("identical-looking text is still sent to the AI (no text shortcut)", async () => {
    const { s, ports } = world(null, { conflict: false, reason: "" });
    await runApproval(ports, input);
    expect(s.judged).toBe(1);
  });
  it("AI unavailable → nothing is approved", async () => {
    const { s, ports } = world(null, null);
    await expect(runApproval(ports, input)).rejects.toThrow();
    expect(s.saved).toEqual([]); expect(s.delivered).toBe(0);
  });
});

describe("action messages are the AI's, sent after success", () => {
  it("fills the saved facts into the AI's message", () => {
    expect(actionMessage("تمام يا فندم، طلبك اتسجل:\n{{summary}}", { reference: "A1", summary: "رقم الطلب A1" })).toBe("تمام يا فندم، طلبك اتسجل:\nرقم الطلب A1");
    expect(actionMessage("اتلغى طلب {{reference}}", { reference: "A1", summary: "" })).toBe("اتلغى طلب A1");
  });
  it("no AI message → caller keeps its existing confirmation", () => expect(actionMessage("  ", { reference: "A1", summary: "x" })).toBeNull());
});

describe("the system never withholds the AI's direct reply on its own rules", () => {
  const intent = { primary_intent: "price", confidence: 0.5, state: "possible", missing_info: [], conflicts: [] };
  const src = [{ id: "item:1", kind: "item" as const, title: "", body: "السعر 100" }];
  it("auto-reply on → sent automatically even with modest classifier confidence", () =>
    expect(decideReply({ systemAutoReply: true, conversationPaused: false, intent, sources: src, providerAvailable: true }).mode).toBe("auto"));
  it("auto-reply off → owner review", () =>
    expect(decideReply({ systemAutoReply: false, conversationPaused: false, intent, sources: src, providerAvailable: true }).mode).toBe("review"));
});

describe("AI pause order carries its customer message", () => {
  it("the handover message draft is recognised so it can be sent after the pause", () => {
    expect(isHandoffNotice(handoffNoticeNode("direct"))).toBe(true);
    expect(isHandoffNotice("direct")).toBe(false);
  });
});

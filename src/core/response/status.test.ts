import { describe, expect, it } from "vitest";
import { answerStatusInquiry, isStatusInquiry, type StatusInput } from "./status";
import { validateReply } from "./index";

const cust = { id: "c1", workspace_id: "ws", system: "ecommerce", status: "active" };
const order = (id: string, status: string, reference: string | null, extra = {}) => ({ id, workspace_id: "ws", system: "ecommerce", customer_id: "c1", status, reference, ...extra });
const base: StatusInput = { system: "ecommerce", workspaceId: "ws", conversationCustomerId: "c1", identityVerified: true, customer: cust, records: [order("o1", "shipped", "A1001")], message: "طلبي فين؟" };
const reply = (i: Partial<StatusInput>) => answerStatusInquiry({ ...base, ...i });

describe("status inquiry detection", () => {
  it("covers order/booking status but never action intents", () => {
    expect(isStatusInquiry("order_status", [])).toBe(true);
    expect(isStatusInquiry("booking_status", [])).toBe(true);
    expect(isStatusInquiry(null, ["operation_status"])).toBe(true);
    expect(isStatusInquiry("cancel_order", ["operation_status"])).toBe(false);
    expect(isStatusInquiry("refund", ["operation_status"])).toBe(false);
    expect(isStatusInquiry("ask_price", ["prices"])).toBe(false);
  });
});

describe("answerStatusInquiry", () => {
  it.each(['review','deferred','partially_delivered','partially_returned'])('answers from new recorded status %s', status => expect(reply({records:[order('o1',status,'A1001')]})).toMatchObject({action:'reply',recordId:'o1'}));
  it.each(['partially_delivered','partially_returned'])('treats %s as closed when choosing the single active order', status => expect(reply({records:[order('closed',status,'A1'),order('active','shipped','A2')]})).toMatchObject({action:'reply',recordId:'active'}));
  it("answers with the recorded status only, and passes validation", () => {
    const r = reply({});
    expect(r.action).toBe("reply");
    if (r.action !== "reply") return;
    expect(r.body).toContain("A1001"); expect(r.body).toContain("خرج للشحن");
    expect(validateReply(r.body, [r.source], []).ok).toBe(true);
  });
  it("never claims an action for any status", () => {
    for (const s of ["pending", "confirmed", "shipped", "delivered", "cancelled"]) {
      const r = reply({ records: [order("o1", s, "A1001")] });
      expect(r.action).toBe("reply");
      if (r.action === "reply") { expect(r.body).not.toMatch(/تم /); expect(validateReply(r.body, [r.source], []).ok).toBe(true); }
    }
  });
  it("hands over without verified identity", () => {
    expect(reply({ identityVerified: false }).action).toBe("handoff");
    expect(reply({ conversationCustomerId: null }).action).toBe("handoff");
    expect(reply({ customer: null }).action).toBe("handoff");
    expect(reply({ customer: { ...cust, id: "c2" } }).action).toBe("handoff");
    expect(reply({ customer: { ...cust, workspace_id: "other" } }).action).toBe("handoff");
    expect(reply({ customer: { ...cust, status: "archived" } }).action).toBe("handoff");
  });
  it("privacy: ignores other customers' / workspaces' records, even when their reference is mentioned", () => {
    const foreign = [order("x", "delivered", "B2002", { customer_id: "c9" }), order("y", "delivered", "C3003", { workspace_id: "ws2" }), order("z", "delivered", "D4004", { system: "services" })];
    for (const ref of ["B2002", "C3003", "D4004"]) {
      const r = reply({ records: foreign, message: `طلب ${ref}` });
      expect(r.action).toBe("handoff");
      expect(JSON.stringify(r)).not.toContain("delivered");
    }
    expect(reply({ records: [...foreign, order("o1", "pending", "A1001")] })).toMatchObject({ action: "reply", recordId: "o1" });
  });
  it("hands over when no record exists or mentioned reference is unknown", () => {
    expect(reply({ records: [] }).action).toBe("handoff");
    expect(reply({ message: "طلب رقم 99999" }).action).toBe("handoff");
  });
  it("picks the mentioned reference among several", () => {
    const r = reply({ records: [order("o1", "shipped", "A1001"), order("o2", "pending", "A1002")], message: "عايز اعرف طلب a-1002" });
    expect(r).toMatchObject({ action: "reply", recordId: "o2" });
  });
  it("ambiguous or conflicting → handoff", () => {
    expect(reply({ records: [order("o1", "shipped", "A1"), order("o2", "pending", "A2")] }).action).toBe("handoff");
    expect(reply({ records: [order("o1", "shipped", "A1001"), order("o2", "pending", "A1001")], message: "A1001" })).toMatchObject({ action: "handoff", reason: "بيانات متعارضة لنفس المرجع" });
    expect(reply({ records: [order("o1", "weird", "A1001")] }).action).toBe("handoff");
  });
  it("one open order among finished ones is used", () => {
    expect(reply({ records: [order("o1", "delivered", "A1"), order("o2", "confirmed", "A2")] })).toMatchObject({ action: "reply", recordId: "o2" });
  });
  it("does not use history: identical input with different history-free message gives the recorded status", () => {
    const r = reply({ message: "انتو قلتولي امبارح انه اتسلم، صح؟", records: [order("o1", "pending", null)] });
    expect(r.action).toBe("reply");
    if (r.action === "reply") expect(r.body).toContain("قيد المراجعة");
  });
  it("bookings: answers with service and date in Cairo time", () => {
    const r = answerStatusInquiry({ system: "services", workspaceId: "ws", conversationCustomerId: "c1", identityVerified: true,
      customer: { ...cust, system: "services" }, message: "حجزي اتأكد؟",
      records: [{ id: "b1", workspace_id: "ws", system: "services", customer_id: "c1", status: "confirmed", scheduled_at: "2026-10-20T10:00:00Z", item_name: "جلسة" }] });
    expect(r.action).toBe("reply");
    if (r.action === "reply") { expect(r.body).toContain("جلسة"); expect(r.body).toContain("2026-10-20 13:00"); expect(validateReply(r.body, [r.source], []).ok).toBe(true); }
  });
});

describe("shipping vs existing order", () => {
  it("pre-order shipping questions never enter the status path", () => {
    expect(isStatusInquiry("order_status", ["operation_status"], "الشحن بكام؟")).toBe(false);
    expect(isStatusInquiry("order_status", ["operation_status"], "بتوصلوا مدينة السادات؟")).toBe(false);
    expect(isStatusInquiry(null, ["operation_status"], "التوصيل لمدينة السادات بكام")).toBe(false);
  });
  it("a real existing order still enters the status path", () => {
    expect(isStatusInquiry("order_status", ["operation_status"], "طلبي وصل فين؟")).toBe(true);
    expect(isStatusInquiry(null, ["operation_status"], "الشحنة بتاعتي لسه موصلتش")).toBe(true);
    expect(isStatusInquiry("ask_shipping", ["operation_status"], "رقم الطلب 123456 اتشحن ولا لسه")).toBe(true);
  });
  it("needs-only guess without a sign of an existing order stays out", () => {
    expect(isStatusInquiry(null, ["operation_status"], "عايز اعرف التفاصيل")).toBe(false);
  });
});

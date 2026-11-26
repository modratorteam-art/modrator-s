import { describe, expect, it } from "vitest";
import { clearDeletedOrder, DELETED_ORDER_NOTE, HAS_RECORDS_NOTE, NO_RECORDS_NOTE, recordsStatus } from "./records";
import { stage4Instructions } from "./stage4";

describe("database truth for orders", () => {
  it("states plainly that there are no orders when the database has none", () => {
    expect(recordsStatus([], null)).toBe(NO_RECORDS_NOTE);
  });
  it("does not claim emptiness when an order exists", () => {
    expect(recordsStatus([{ id: "1" }], null)).toBe(HAS_RECORDS_NOTE);
    expect(recordsStatus([], { id: "1" })).toBe(HAS_RECORDS_NOTE);
  });
  it("wipes a deleted order from memory (old code, pending info, action status)", () => {
    const s = clearDeletedOrder({ "آخر طلب طلبه العميل": "#A12", "حالة آخر إجراء": "بانتظار العنوان", "المعلومات الناقصة المطلوبة من العميل": "العنوان", "آخر نية للعميل": "شراء" });
    expect(s?.["آخر طلب طلبه العميل"]).toBe(DELETED_ORDER_NOTE);
    expect(s?.["حالة آخر إجراء"]).toBe("ملغي");
    expect(s?.["المعلومات الناقصة المطلوبة من العميل"]).toBe("لا يوجد");
    expect(s?.["آخر نية للعميل"]).toBe("شراء");
  });
  it("forbids confirming unregistered orders even with an owner prompt", () => {
    expect(stage4Instructions("برومبت المالك")).toContain("يُحظر تماماً تأكيد وجود أي طلب");
  });
});

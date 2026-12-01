import { describe, expect, it } from "vitest";
import { ASK_EDIT, cancelStep, manageSchema, offerText, parseManage, roundOfferAmount, savedOrderText } from "./order-manage";

describe("saved order management rules", () => {
  it("extracts a quantity and address edit without inventing other fields", () => {
    const result = parseManage({ action: "edit", quantity: 3, address: "شارع التحرير عمارة 12" });
    expect(result).toMatchObject({ action: "edit", quantity: 3, address: "شارع التحرير عمارة 12" });
    expect(result.name).toBeUndefined();
    expect(manageSchema.safeParse(result).success).toBe(true);
  });

  it("runs the cancellation retention cycle in order", () => {
    expect(cancelStep("confirmed", 0)).toBe("ask_reason");
    expect(cancelStep("confirmed", 1)).toBe("offer");
    expect(cancelStep("confirmed", 2)).toBe("handover");
    expect(cancelStep("shipped", 0)).toBe("shipped");
  });

  it("never exposes a bot cancellation action, even after repeated attempts", () => {
    for (const attempts of [0, 1, 2, 3, 10])
      expect(cancelStep("confirmed", attempts)).not.toBe("cancel");
    expect(parseManage({ action: "cancel" }).action).toBe("cancel");
  });

  it("keeps the same order reference in the updated summary", () => {
    const text = savedOrderText(
      "تم تعديل طلبك رقم ORD-42.",
      {
        reference: "ORD-42",
        subtotal: 300,
        shipping_amount: 60,
        discount_amount: 30,
        total: 330,
        recipient_name: "أحمد",
        phone: "01012345678",
        shipping_city: "القاهرة",
        shipping_address: "شارع النصر 12",
      },
      "شنطة",
      2,
    );
    expect(text).toContain("ORD-42");
    expect(text).toContain("الخصم: 30 ج.م");
    expect(text).toContain("العدد: 2");
  });

  it("turns percentage discounts into a clean whole amount rounded to five", () => {
    const text = offerText({ id: "offer", title: "عرض داخلي", details: "لا تعرض النسبة للعميل", discount_percent: 2 }, 660);
    expect(roundOfferAmount(660 * 2 / 100)).toBe(15);
    expect(text).toContain("15 جنيه");
    expect(text).not.toContain("2%");
    expect(text).not.toContain("عرض داخلي");
    expect(text).not.toContain("لا تعرض النسبة للعميل");
  });

  it("asks what to change instead of confirming an empty edit", () => {
    expect(parseManage({ action: "edit" }).quantity).toBeUndefined();
    expect(ASK_EDIT).toContain("تحب تعدّل إيه");
  });
});

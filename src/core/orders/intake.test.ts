import { describe, expect, it } from "vitest";
import { askMissingText, confirmationText, intakeApplies, mergeDraft, missingSlots, normalizeEgyptPhone, orderReference, orderTotals, parseExtracted, shippingFor } from "./intake";

describe("order taking", () => {
  it("accepts only 11-digit Egyptian mobiles", () => {
    expect(normalizeEgyptPhone("01012345678")).toBe("01012345678");
    expect(normalizeEgyptPhone("+20 101 234 5678")).toBe("01012345678");
    expect(normalizeEgyptPhone("٠١١٢٣٤٥٦٧٨٩")).toBe("01123456789");
    expect(normalizeEgyptPhone("0101234567")).toBeNull();
    expect(normalizeEgyptPhone("01312345678")).toBeNull();
  });

  it("needs exactly five details: name, phone, governorate, address, quantity", () => {
    expect(missingSlots({})).toEqual(["recipient_name", "phone", "governorate", "shipping_address", "quantity"]);
    const { draft } = mergeDraft({}, { recipient_name: "أحمد علي", phone: "01012345678", governorate: "الجيزة", shipping_address: "الهرم شارع العريش عمارة 5", quantity: 2 });
    expect(missingSlots(draft)).toEqual([]);
  });

  it("collects details step by step and never forgets earlier ones", () => {
    let d = mergeDraft({}, { recipient_name: "منى" }).draft;
    d = mergeDraft(d, { phone: "01112345678" }).draft;
    d = mergeDraft(d, { governorate: "القاهرة", shipping_address: "مدينة نصر شارع عباس العقاد 10" }).draft;
    expect(missingSlots(d)).toEqual(["quantity"]);
    d = mergeDraft(d, { quantity: 1 }).draft;
    expect(missingSlots(d)).toEqual([]);
    expect(d.recipient_name).toBe("منى");
  });

  it("reports a wrong phone instead of saving it", () => {
    const r = mergeDraft({ recipient_name: "منى" }, { phone: "0123" });
    expect(r.invalid).toEqual(["phone"]);
    expect(r.draft.phone).toBeUndefined();
    expect(askMissingText(r.draft, missingSlots(r.draft), r.invalid, "ساعة")).toContain("11 رقم");
  });

  it("asks only for the missing details", () => {
    const d = { recipient_name: "منى", shipping_address: "مدينة نصر شارع 10", governorate: "القاهرة", quantity: 1 };
    const t = askMissingText(d, missingSlots(d), [], "ساعة");
    expect(t).toContain("رقم التليفون");
    expect(t).not.toContain("ممكن بس الاسم");
  });

  it("prices shipping from the governorate table, else the default fee, else unknown", () => {
    const rates = [{ region: "القاهرة", price: 50 }, { region: "الإسكندرية", price: 70 }];
    expect(shippingFor("قاهره", rates, null)).toEqual({ fee: 50, region: "القاهرة" });
    expect(shippingFor("محافظة الاسكندرية", rates, null)).toEqual({ fee: 70, region: "الإسكندرية" });
    expect(shippingFor("أسوان", rates, 90)).toEqual({ fee: 90, region: null });
    expect(shippingFor("أسوان", rates, null)).toEqual({ fee: null, region: null });
  });

  it("total = unit price × quantity + shipping", () => {
    expect(orderTotals(300, 2, 50)).toEqual({ subtotal: 600, shipping: 50, total: 650 });
  });

  it("confirmation shows the code, details and the amount due on delivery", () => {
    const t = confirmationText({ reference: orderReference("abcd1234-0000-0000-0000-000000000000"), itemName: "ساعة", quantity: 2, recipient: "منى", phone: "01112345678",
      address: "مدينة نصر", governorate: "القاهرة", subtotal: 600, shipping: 50, total: 650 });
    expect(t).toContain("#ABCD1234");
    expect(t).toContain("650 ج.م");
    expect(t).toContain("01112345678");
    expect(t).toContain("المندوب");
  });

  it("runs only for shops, on order intent, an open draft, or a change to an open order", () => {
    expect(intakeApplies({ system: "services", intent: "place_order", draftActive: false, hasOpenOrder: false, message: "" })).toBe(false);
    expect(intakeApplies({ system: "ecommerce", intent: "place_order", draftActive: false, hasOpenOrder: false, message: "" })).toBe(true);
    expect(intakeApplies({ system: "ecommerce", intent: "ask_price", draftActive: true, hasOpenOrder: false, message: "" })).toBe(true);
    expect(intakeApplies({ system: "ecommerce", intent: "other", draftActive: false, hasOpenOrder: true, message: "عايز أغير العنوان" })).toBe(true);
    expect(intakeApplies({ system: "ecommerce", intent: "ask_price", draftActive: false, hasOpenOrder: false, message: "بكام" })).toBe(false);
  });

  it("parses AI output defensively", () => {
    expect(parseExtracted({ action: "hack", quantity: "٢" })).toMatchObject({ action: "none", quantity: 2 });
  });
});

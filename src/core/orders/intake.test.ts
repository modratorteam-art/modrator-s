import { describe, expect, it } from "vitest";
import { customerCanEdit, askMissingText, confirmationText, feeFromCard, looksLikeConfirmation, pickOption, resolveShipping, intakeApplies, mergeDraft, missingSlots, normalizeEgyptPhone, orderReference, orderTotals, parseExtracted, shippingFor } from "./intake";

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
    expect(intakeApplies({ system: "ecommerce", intent: "other", draftActive: false, hasOpenOrder: false, hasShippedOrder: true, message: "عايز أغير العنوان" })).toBe(true);
  });

  it("parses AI output defensively", () => {
    expect(parseExtracted({ action: "hack", quantity: "٢" })).toMatchObject({ action: "none", quantity: 2 });
  });

  it("price options: customer's choice, synonyms, the earlier choice, the only one, else ask", () => {
    const opts = [{ id: "w", name: "جملة", price: 120 }, { id: "p", name: "بالقطعة", price: 220 }];
    expect(pickOption(opts, "بالقطعة", null)).toMatchObject({ kind: "picked", option: { id: "p", price: 220 } });
    expect(pickOption(opts, "قطاعي", null)).toMatchObject({ kind: "picked", option: { id: "p" } });
    expect(pickOption(opts, "جمله", null)).toMatchObject({ kind: "picked", option: { id: "w" } });
    expect(pickOption(opts, null, "w")).toMatchObject({ kind: "picked", option: { id: "w" } });
    expect(pickOption(opts, null, null)).toMatchObject({ kind: "ask" });
    expect(pickOption([opts[1]!], null, null)).toMatchObject({ kind: "picked", option: { id: "p" } });
    expect(pickOption([], "قطاعي", null)).toEqual({ kind: "none" });
  });

  it("delivery fee from a card only when that number is written in it", () => {
    const cards = [{ id: "c", description: "سعر التوصيل فى اى مكان فى مصر 75 يصلك للبيت من 3 الى 5 ايام" }];
    expect(feeFromCard(75, "c", cards)).toBe(75);
    expect(feeFromCard(50, "c", cards)).toBeNull();
    expect(feeFromCard(75, "other", cards)).toBeNull();
    expect(feeFromCard(75, null, cards)).toBeNull();
  });

  it("shipping: table region first, then the card fee, then the default", () => {
    const rates = [{ region: "القاهرة", price: 60 }];
    expect(resolveShipping("القاهرة", rates, 75, 90)).toMatchObject({ fee: 60, source: "rate" });
    expect(resolveShipping("المنيا", rates, 75, 90)).toMatchObject({ fee: 75, source: "card" });
    expect(resolveShipping("المنيا", rates, null, 90)).toMatchObject({ fee: 90, source: "default" });
    expect(resolveShipping("المنيا", rates, null, null)).toMatchObject({ fee: null });
  });

  it("short agreements count as confirmation, cancels and questions do not", () => {
    expect(looksLikeConfirmation("لا مفيش حاجه كدا تمام")).toBe(true);
    expect(looksLikeConfirmation("تمام")).toBe(true);
    expect(looksLikeConfirmation("لا خلاص الغي الطلب")).toBe(false);
    expect(looksLikeConfirmation("الشحن بياخد كام يوم؟")).toBe(false);
  });
});

describe("customer self-edit window", () => {
  it("allows changes only before the order ships", () => {
    expect(customerCanEdit("pending")).toBe(true);
    expect(customerCanEdit("confirmed")).toBe(true);
    expect(customerCanEdit("shipped")).toBe(false);
    expect(customerCanEdit("delivered")).toBe(false);
    expect(customerCanEdit("cancelled")).toBe(false);
  });
});

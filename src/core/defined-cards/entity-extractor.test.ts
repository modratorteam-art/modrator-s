import { describe, expect, it } from "vitest";
import { extractUniversalEntities } from "./entity-extractor";

describe("المحطة 5.2: استخراج الكيانات الشامل", () => {
  it("يستخرج بيانات الشحن والاتصال حتى في استفسار", () => {
    const entities = extractUniversalEntities("هو الهيربراش بكام؟ وأنا ساكن في طنطا جنب المحطة ورقمي 01012345678");
    expect(entities.contact.phoneNumber).toBe("01012345678");
    expect(entities.shipping.governorate).toBe("طنطا");
    expect(entities.shipping.landmark).toContain("المحطة");
  });
  it("يستخرج الاسم ورقم الهاتف", () => {
    const entities = extractUniversalEntities("معاك أحمد السيد ورقمي 01198765432");
    expect(entities.contact.recipientName).toContain("أحمد السيد");
    expect(entities.contact.phoneNumber).toBe("01198765432");
  });
  it("يستخرج الكمية وإشارة الخصم", () => {
    const entities = extractUniversalEntities("محتاج قطعتين وفيه كود خصم متاح؟");
    expect(entities.order.quantity).toBe(2);
    expect(entities.signals.discountInquiry).toBe(true);
  });
  it("يستخرج الهاتف المشرقي ويعيده إلى الصيغة المحلية", () => {
    const entities = extractUniversalEntities("رقمي ٠١٠١٢٣٤٥٦٧٨");
    expect(entities.contact.phoneNumber).toBe("01012345678");
  });
});

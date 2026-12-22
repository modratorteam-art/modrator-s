import { describe, expect, it } from "vitest";
import { consolidateEntities, normalizeEasternDigits, normalizeEgyptianPhoneNumber } from "./entity-consolidator";
import type { UniversalExtractedEntities } from "./types";

const initialEntities: UniversalExtractedEntities = {
  contact: { recipientName: "محمد علي", phoneNumber: "01011112222", normalizedPhone: "01011112222" },
  shipping: { governorate: "القاهرة", rawAddressText: "المعادي شارع النصر" },
  order: { quantity: 1 },
  signals: {},
  supersededHistory: [],
  confidenceScore: 0.9,
};

describe("المحطة 5.3: توحيد وتصحيح الكيانات", () => {
  it("يحول الأرقام المشرقية ويطبع الهواتف المصرية", () => {
    expect(normalizeEasternDigits("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizeEgyptianPhoneNumber("٠١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizeEgyptianPhoneNumber("+201198765432")).toBe("01198765432");
    expect(normalizeEgyptianPhoneNumber("00201012345678")).toBe("01012345678");
  });
  it("يعتمد تصحيح المحافظة والعنوان ويوثقهما", () => {
    const updated = consolidateEntities(initialEntities, { shipping: { governorate: "الجيزة", rawAddressText: "الدقي جنب المترو" } });
    expect(updated.shipping.governorate).toBe("الجيزة");
    expect(updated.shipping.rawAddressText).toBe("الدقي جنب المترو");
    expect(updated.supersededHistory.length).toBe(2);
    expect(updated.supersededHistory[0]?.previousValue).toBe("القاهرة");
    expect(updated.supersededHistory[0]?.newValue).toBe("الجيزة");
  });
  it("يعتمد تصحيح رقم الهاتف ويطبع الرقم الجديد", () => {
    const updated = consolidateEntities(initialEntities, { contact: { phoneNumber: "01233334444" } });
    expect(updated.contact.phoneNumber).toBe("01233334444");
    expect(updated.contact.normalizedPhone).toBe("01233334444");
    expect(updated.supersededHistory.some((entry) => entry.field === "phoneNumber")).toBe(true);
  });
  it("يحافظ على القيم السابقة عند غياب تصحيح", () => {
    const updated = consolidateEntities(initialEntities, { order: { quantity: 2 } });
    expect(updated.contact.phoneNumber).toBe(initialEntities.contact.phoneNumber);
    expect(updated.order.quantity).toBe(2);
  });
});

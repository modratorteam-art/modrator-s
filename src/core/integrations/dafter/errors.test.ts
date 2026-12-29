import { describe, expect, it } from "vitest";
import { dafterRejectionMessage } from "./errors";

describe("Dafter safe rejection messages", () => {
  it("distinguishes a mismatched signature from an account that needs reconnection", () => {
    const signature = dafterRejectionMessage(401, '{"error":"invalid_signature"}');
    expect(signature).toContain("حماية الربط");
    expect(signature).toContain("الطلب محفوظ");
    expect(signature).not.toContain("أعد ربط حسابك");
    expect(dafterRejectionMessage(401, '{"error":"invalid_bearer_token"}')).toContain(
      "أعد ربط حسابك",
    );
  });
  it("requires approval for missing scope and rejects cross-installation writes", () => {
    expect(dafterRejectionMessage(403, '{"error":"insufficient_scope"}')).toContain(
      "وافق على صلاحية إرسال الطلبات",
    );
    expect(dafterRejectionMessage(403, '{"error":"installation_mismatch"}')).toContain(
      "لم يُرسل لحساب آخر",
    );
  });
  it("never reflects arbitrary response content or extra fields", () => {
    expect(
      dafterRejectionMessage(
        401,
        '{"error":"unknown-private-content","token":"private-test-content"}',
      ),
    ).toBe("رفض Dafter الطلب برمز HTTP 401");
    expect(dafterRejectionMessage(503, "<html>private-test-content</html>")).toBe(
      "رفض Dafter الطلب برمز HTTP 503",
    );
    expect(
      dafterRejectionMessage(401, '{"error":"invalid_signature","details":"private-test-content"}'),
    ).not.toContain("private-test-content");
  });
  it("identifies missing receiver setup without suggesting bypassing security", () => {
    expect(dafterRejectionMessage(503, '{"error":"webhook_not_configured"}')).toContain(
      "لم يجهز حماية استقبال الطلبات",
    );
  });
  it("translates only allowed missing fields in a Dafter 422 validation error", () => {
    const message = dafterRejectionMessage(
      422,
      JSON.stringify({
        error: "validation_error",
        missing_fields: [
          "modrator_order_id",
          "items[0].modrator_product_id",
          "financials.total_cod_amount",
        ],
      }),
    );
    expect(message).toBe(
      "رفض Dafter الطلب بسبب نقص أو بطلان الحقول التالية: معرّف الطلب، معرّف المنتج في البند #1، الإجمالي شامل الشحن.",
    );
  });
  it("does not reflect unknown or private missing-field strings", () => {
    const message = dafterRejectionMessage(
      422,
      JSON.stringify({
        error: "validation_error",
        missing_fields: ["unknown_secret", "private-test-content"],
      }),
    );
    expect(message).toBe("رفض Dafter الطلب برمز HTTP 422");
    expect(message).not.toContain("private-test-content");
  });
});

it("translates known provider rejection codes safely", () => {
  expect(dafterRejectionMessage(404, '{"error":"order_not_found"}')).toBe(
    "رفض Dafter التحديث لأن الطلب غير موجود لديه بعد؛ يجب إرسال إنشاء الطلب أولاً.",
  );
  expect(dafterRejectionMessage(422, '{"error":"delivery_zone_not_found"}')).toContain(
    "منطقة التوصيل غير موجودة",
  );
  expect(dafterRejectionMessage(422, '{"error":"variant_mapping_not_found"}')).toContain(
    "الأصناف أو المتغيرات غير مربوط",
  );
});

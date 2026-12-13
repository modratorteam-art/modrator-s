import { describe, expect, it } from "vitest";
import { dafterRejectionMessage } from "./errors";

describe("Dafter safe rejection messages", () => {
  it("distinguishes a mismatched signature from an account that needs reconnection", () => {
    const signature = dafterRejectionMessage(401, '{"error":"invalid_signature"}');
    expect(signature).toContain("حماية الربط");
    expect(signature).toContain("الطلب محفوظ");
    expect(signature).not.toContain("أعد ربط حسابك");
    expect(dafterRejectionMessage(401, '{"error":"invalid_bearer_token"}')).toContain("أعد ربط حسابك");
  });
  it("requires approval for missing scope and rejects cross-installation writes", () => {
    expect(dafterRejectionMessage(403, '{"error":"insufficient_scope"}')).toContain("وافق على صلاحية إرسال الطلبات");
    expect(dafterRejectionMessage(403, '{"error":"installation_mismatch"}')).toContain("لم يُرسل لحساب آخر");
  });
  it("never reflects arbitrary response content or extra fields", () => {
    expect(dafterRejectionMessage(401, '{"error":"unknown-private-content","token":"private-test-content"}'))
      .toBe("رفض Dafter الطلب برمز HTTP 401");
    expect(dafterRejectionMessage(503, '<html>private-test-content</html>'))
      .toBe("رفض Dafter الطلب برمز HTTP 503");
    expect(dafterRejectionMessage(401, '{"error":"invalid_signature","details":"private-test-content"}'))
      .not.toContain("private-test-content");
  });
  it("identifies missing receiver setup without suggesting bypassing security", () => {
    expect(dafterRejectionMessage(503, '{"error":"webhook_not_configured"}')).toContain("لم يجهز حماية استقبال الطلبات");
  });
});
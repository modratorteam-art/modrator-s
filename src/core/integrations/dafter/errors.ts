/** Provider bodies are untrusted: only known error codes may affect user-facing text. */
export function dafterRejectionMessage(status: number, body: string): string {
  let code = "";
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && "error" in parsed && typeof parsed.error === "string")
      code = parsed.error;
  } catch { /* Non-JSON errors use a safe fallback. */ }
  if (status === 401 && code === "invalid_signature")
    return "تعذرت المزامنة: إعداد حماية الربط بين التطبيق ودافر غير متطابق. الطلب محفوظ، ويلزم إصلاح الربط قبل إعادة الإرسال.";
  if (status === 401 && code === "invalid_bearer_token")
    return "تعذرت المزامنة: دافر رفض اتصال الحساب. أعد ربط حسابك بدافر؛ الطلب محفوظ.";
  if (status === 403 && code === "insufficient_scope")
    return "تعذرت المزامنة: اتصال دافر لا يسمح بإرسال الطلبات. أعد ربط الحساب ووافق على صلاحية إرسال الطلبات.";
  if (status === 403 && ["installation_mismatch", "invalid_installation_authorization"].includes(code))
    return "تعذرت المزامنة: ربط دافر لا يطابق مساحة العمل. الطلب محفوظ ولم يُرسل لحساب آخر.";
  if (status === 503 && code === "webhook_not_configured")
    return "تعذرت المزامنة: دافر لم يجهز حماية استقبال الطلبات بعد. الطلب محفوظ.";
  return `رفض Dafter الطلب برمز HTTP ${status}`;
}
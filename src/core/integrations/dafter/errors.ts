/** Provider bodies are untrusted: only known error codes may affect user-facing text. */
const ALLOWED_MISSING_FIELDS: Record<string, string> = {
  modrator_order_id: "معرّف الطلب",
  items: "بنود الطلب",
  "financials.total_cod_amount": "الإجمالي شامل الشحن",
};
const ITEM_PRODUCT_ID_PATTERN = /^items\[(\d+)\]\.modrator_product_id$/;

export function dafterRejectionMessage(status: number, body: string): string {
  let code = "";
  let parsedBody: Record<string, unknown> | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      parsedBody = parsed as Record<string, unknown>;
      if (typeof parsedBody["error"] === "string") code = parsedBody["error"];
    }
  } catch {
    /* Non-JSON errors use a safe fallback. */
  }
  if (status === 401 && code === "invalid_signature")
    return "تعذرت المزامنة: إعداد حماية الربط بين التطبيق ودافر غير متطابق. الطلب محفوظ، ويلزم إصلاح الربط قبل إعادة الإرسال.";
  if (status === 401 && code === "invalid_bearer_token")
    return "تعذرت المزامنة: دافر رفض اتصال الحساب. أعد ربط حسابك بدافر؛ الطلب محفوظ.";
  if (status === 403 && code === "insufficient_scope")
    return "تعذرت المزامنة: اتصال دافر لا يسمح بإرسال الطلبات. أعد ربط الحساب ووافق على صلاحية إرسال الطلبات.";
  if (
    status === 403 &&
    ["installation_mismatch", "invalid_installation_authorization"].includes(code)
  )
    return "تعذرت المزامنة: ربط دافر لا يطابق مساحة العمل. الطلب محفوظ ولم يُرسل لحساب آخر.";
  if (status === 503 && code === "webhook_not_configured")
    return "تعذرت المزامنة: دافر لم يجهز حماية استقبال الطلبات بعد. الطلب محفوظ.";
  if (status === 404 && code === "order_not_found")
    return "رفض Dafter التحديث لأن الطلب غير موجود لديه بعد؛ يجب إرسال إنشاء الطلب أولاً.";
  if (status === 422 && code === "delivery_zone_not_found")
    return "رفض Dafter الطلب لأن منطقة التوصيل غير موجودة أو غير نشطة في Dafter.";
  if (status === 422 && ["product_mapping_not_found", "variant_mapping_not_found"].includes(code))
    return "رفض Dafter الطلب لأن أحد الأصناف أو المتغيرات غير مربوط في Dafter.";
  if (status === 422 && code === "validation_error") {
    const rawFields = parsedBody?.["missing_fields"];
    if (Array.isArray(rawFields)) {
      const labels = rawFields.flatMap((field): string[] => {
        if (typeof field !== "string") return [];
        if (Object.prototype.hasOwnProperty.call(ALLOWED_MISSING_FIELDS, field))
          return [ALLOWED_MISSING_FIELDS[field]!];
        const match = ITEM_PRODUCT_ID_PATTERN.exec(field);
        if (!match) return [];
        const index = Number(match[1]);
        return Number.isSafeInteger(index) && index >= 0
          ? [`معرّف المنتج في البند #${index + 1}`]
          : [];
      });
      if (labels.length > 0)
        return `رفض Dafter الطلب بسبب نقص أو بطلان الحقول التالية: ${labels.join("، ")}.`;
    }
  }
  return `رفض Dafter الطلب برمز HTTP ${status}`;
}

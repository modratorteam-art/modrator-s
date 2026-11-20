// Pure WhatsApp Cloud API helpers (no I/O): typing indicator, account-update events,
// out-of-window template planning, Embedded Signup outcome messages. Tested in whatsapp.test.ts.

/** Official "read + typing" body for POST /{phone_number_id}/messages. */
export function typingBody(messageId: string) {
  return { messaging_product: "whatsapp", status: "read", message_id: messageId, typing_indicator: { type: "text" } };
}

export type AccountUpdateEffect = { kind: "disconnect" | "restrict" | "info"; reason: string };

/** Map an `account_update` webhook event to what we do with the connection. Unknown events → null (stored only). */
export function accountUpdateEffect(event: string, banState?: string | null): AccountUpdateEffect | null {
  switch (event) {
    case "PARTNER_REMOVED": return { kind: "disconnect", reason: "تم إلغاء ربط الرقم بتطبيقنا من Meta — أعد الربط" };
    case "ACCOUNT_DELETED": return { kind: "disconnect", reason: "تم حذف حساب واتساب للأعمال من Meta — أعد الربط" };
    case "DISABLED_UPDATE": return { kind: "disconnect", reason: "عطّلت Meta حساب واتساب للأعمال — راجع Business Manager" };
    case "ACCOUNT_VIOLATION": return { kind: "restrict", reason: "Meta سجّلت مخالفة على الحساب — راجع Business Manager" };
    case "ACCOUNT_RESTRICTION": return { kind: "restrict", reason: "Meta قيّدت الإرسال على هذا الحساب مؤقتًا" };
    case "ACCOUNT_BANNED": return { kind: "disconnect", reason: "حظرت Meta حساب واتساب للأعمال" };
    case "PHONE_NUMBER_NAME_UPDATE": return { kind: "info", reason: "تم تحديث اسم الرقم في Meta" };
    default: return banState ? { kind: "restrict", reason: `حالة الحساب في Meta: ${banState}` } : null;
  }
}

export type TemplateConfig = { name: string; language: string } | null;

/**
 * Outside the 24h customer-service window free text is not allowed by Meta.
 * With an approved template configured we send that template instead (never the free text); otherwise fail permanently.
 */
export function outsideWindowPlan(inWindow: boolean, tpl: TemplateConfig):
  { action: "send_text" } | { action: "send_template"; name: string; language: string } | { action: "fail"; error: string } {
  if (inWindow) return { action: "send_text" };
  if (tpl && /^[a-z0-9_]{1,512}$/.test(tpl.name) && /^[a-z]{2,3}(_[A-Z]{2})?$/.test(tpl.language))
    return { action: "send_template", name: tpl.name, language: tpl.language };
  return { action: "fail", error: "خارج نافذة 24 ساعة في WhatsApp — لا يوجد قالب معتمد مضبوط لإعادة فتح المحادثة" };
}

export function templateBody(to: string, name: string, language: string) {
  return { messaging_product: "whatsapp", to: to.replace(/\D/g, ""), type: "template", template: { name, language: { code: language } } };
}

/** Parse a `WHATSAPP_REENGAGE_TEMPLATE` value like "follow_up:ar". */
export function parseTemplateSetting(v: string | null | undefined): TemplateConfig {
  const m = (v ?? "").trim().match(/^([a-z0-9_]+):([a-z]{2,3}(?:_[A-Z]{2})?)$/);
  return m ? { name: m[1]!, language: m[2]! } : null;
}

export type SignupSession = { event?: string; phone_number_id?: string; waba_id?: string; error_message?: string; current_step?: string };

/** Turn the Embedded Signup result (FB.login response + session message) into an action or a clear user message. */
export function signupOutcome(code: string | null | undefined, s: SignupSession):
  { ok: true; coexistence: boolean } | { ok: false; message: string } {
  if (s.event === "CANCEL") return { ok: false, message: s.current_step ? `تم إلغاء الربط عند خطوة: ${s.current_step}` : "تم إلغاء الربط" };
  if (s.event === "ERROR") return { ok: false, message: `رفضت Meta الربط: ${s.error_message ?? "خطأ غير معروف"}` };
  if (!code) return { ok: false, message: "لم تكتمل الموافقة على Meta — أعد المحاولة" };
  if (!s.phone_number_id || !s.waba_id) return { ok: false, message: "لم يتم اختيار رقم واتساب — أعد المحاولة واختر الرقم" };
  return { ok: true, coexistence: s.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" };
}

/** Human message for known Meta errors during coexistence/registration. */
export function coexistenceErrorHint(text: string): string | null {
  if (/2388103|not eligible|ineligible/i.test(text)) return "هذا الرقم غير مؤهل لـ Coexistence (يلزم تطبيق WhatsApp Business محدث ونشاط على الرقم لمدة كافية ودولة مدعومة). البديل: اربطه كرقم Cloud API فقط.";
  if (/131031|locked/i.test(text)) return "الحساب مقفل من Meta — راجع Business Manager.";
  if (/133005|pin/i.test(text)) return "رقم التحقق بخطوتين للرقم غير مطابق — عطّله من تطبيق واتساب ثم أعد الربط.";
  return null;
}

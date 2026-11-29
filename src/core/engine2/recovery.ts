/** Self-correction rules for the reply engine: classify a late-stage failure, retry from the decision stage, then alert. */
export const MAX_REPLY_ATTEMPTS = 2;
export type FailureKind = 'missing_info' | 'other';
export interface FailureNote { attempt: number; stage: number; component: string; kind: FailureKind; code: string; reason: string }

const RULES: { code: string; kind: FailureKind; test: RegExp; reason: string }[] = [
  { code: 'unapproved_attachment', kind: 'missing_info', test: /مرفقًا غير معتمد/, reason: 'الرد اختار صورة أو ملفًا غير موجود في البطاقات المعتمدة' },
  { code: 'missing_attachment', kind: 'missing_info', test: /مرفق الرد غير موجود/, reason: 'الصورة أو الملف المختار للرد لم يعد موجودًا؛ أعد رفعه في البطاقة' },
  { code: 'empty_reply', kind: 'missing_info', test: /لم تصل صياغة الرد|الرد النهائي فارغ/, reason: 'لم يجد النظام معلومة كافية لكتابة رد' },
  { code: 'card_unavailable', kind: 'missing_info', test: /بطاقة مرشحة لم تعد متاحة|ضوابط الرد المرتبطة/, reason: 'بطاقة أو ضابط مطلوب للرد غير متاح' },
  { code: 'invalid_reply_format', kind: 'other', test: /صياغة الرد النهائي غير صالحة/, reason: 'صيغة الرد المكتوب غير صالحة' },
];

export function classifyFailure(message: string): { kind: FailureKind; code: string; reason: string } {
  const rule = RULES.find(r => r.test.test(message));
  return rule ? { kind: rule.kind, code: rule.code, reason: rule.reason } : { kind: 'other', code: 'technical', reason: message || 'خطأ غير معروف' };
}

/** Component name for a retry attempt, so every attempt keeps its own trace row. */
export const attemptKey = (component: string, attempt: number) => attempt <= 1 ? component : `${component}_try${attempt}`;

/** Note shown to the decision and writing stages on a retry. */
export function retryNotice(notes: FailureNote[]) {
  if (!notes.length) return null;
  return { تنبيه: 'هذه محاولة أخرى نتيجة حدوث خطأ في المحاولة السابقة. راجع القرار مع وضع الخطأ في الاعتبار وتجنب تكراره.', الأخطاء: notes.map(n => ({ المحاولة: n.attempt, المرحلة: n.stage, النوع: n.code, السبب: n.reason })) };
}

/** Final failure after all attempts; carries the classification for alert routing. */
export class ReplyAttemptsExhausted extends Error {
  constructor(public notes: FailureNote[]) {
    super(`فشل الرد بعد ${notes.length} محاولات: ${notes[notes.length - 1]?.reason ?? ''}`);
  }
  get kind(): FailureKind { return this.notes[this.notes.length - 1]?.kind ?? 'other'; }
}

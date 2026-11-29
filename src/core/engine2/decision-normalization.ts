import { DECISIONS } from './architecture';
import { canonical, isEmptyValue, valueText } from './normalization';

type Decision = typeof DECISIONS[number];
export const ACTION_NAMES = ['update_customer', 'create_order', 'update_order', 'cancel_order', 'create_booking', 'update_booking', 'cancel_booking', 'escalate'] as const;
/**
 * Aliases are whole-phrase equivalents of ONE registered decision. Deliberately absent, because they do not
 * identify a single decision: «الرد», «الإجابة», «الموافقة», «تنفيذ إجراء», «متابعة إجراء», «احتواء الشكوى»,
 * «تأكيد البيانات», «استفسار من العميل», «طلب تفاصيل». Those stay unknown and are never guessed.
 */
const aliases: Partial<Record<Decision, readonly string[]>> = {
  'بدء إجراء': ['بدأ إجراء', 'البدء في إجراء', 'البدء بإجراء', 'بدء تنفيذ إجراء', 'start_action', 'start action'],
  'استكمال إجراء قائم': ['استكمال الإجراء القائم', 'متابعة إجراء قائم', 'تكملة إجراء قائم', 'continue_action', 'continue existing action'],
  'الرد بالمعلومات': ['الرد بالمعلومة', 'تقديم المعلومات', 'تقديم المعلومة', 'reply_with_information', 'provide_information'],
  'طلب توضيح': ['طلب استيضاح', 'استيضاح', 'طلب التوضيح', 'request_clarification', 'ask_clarification'],
  'طلب معلومات ناقصة': ['طلب بيانات ناقصة', 'طلب المعلومات الناقصة', 'طلب البيانات الناقصة', 'استيفاء البيانات الناقصة', 'استكمال النواقص', 'request_missing_information', 'request_missing_info'],
  'عرض اختيارات': ['عرض خيارات', 'عرض الخيارات', 'عرض الاختيارات', 'تقديم بدائل', 'تخيير العميل', 'show_options', 'offer_options'],
  'ترشيح منتج أو خدمة': ['اقتراح منتج أو خدمة', 'التوصية بمنتج أو خدمة', 'ترشيح منتج', 'ترشيح خدمة', 'اقتراح منتج', 'التوصية بمنتج', 'recommend_product_or_service'],
  'التعامل مع اعتراض': ['معالجة الاعتراض', 'معالجة اعتراض', 'التعامل مع الاعتراض', 'handle_objection'],
  'تصعيد لموظف بشري': ['تصعيد لموظف بشرى', 'تحويل لموظف بشري', 'تصعيد لبشري', 'تحويل لموظف', 'تصعيد لموظف', 'escalate_to_human', 'human_handover'],
  'تأكيد معلومة أو اتفاق': ['تأكيد معلومات أو اتفاق', 'تثبيت الاتفاق', 'تأكيد الاتفاق', 'confirm_information_or_agreement'],
};
/** Same phrase without the definite article on each word («رد بالمعلومات» = «الرد بالمعلومات»). */
const phrase = (v: string) => canonical(v).split(' ').map(w => w.replace(/^ال(?=.{2,})/, '').replace(/^([بلكف])ال(?=.{2,})/, '$1')).join(' ');
export function normalizeDecision(value: unknown): Decision | null {
  if (typeof value !== 'string') return null;
  const wanted = phrase(value);
  if (!wanted) return null;
  const matches = DECISIONS.filter(d => [d, ...(aliases[d] ?? [])].some(v => phrase(v) === wanted));
  return matches.length === 1 ? matches[0] ?? null : null;
}
export interface DecisionIssue { index: number; kind: 'corrected' | 'invalid' | 'isolated'; reason: string }
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Wording-only fields: any shape becomes text, absence becomes empty. They never drive execution. */
const plainText = (v: unknown) => isEmptyValue(v) ? '' : valueText(v);
/** A list given as one string or with empty markers keeps every real item; nothing is added. */
function list(v: unknown): string[] | null {
  if (isEmptyValue(v)) return [];
  if (typeof v === 'string') return [v.replace(/\s+/g, ' ').trim()];
  if (!Array.isArray(v)) return null;
  return v.filter(x => !isEmptyValue(x)).map(x => valueText(x));
}
/** Action names are exact technical values: only case/spacing is repaired, never a similar name. */
function actionName(v: unknown): string | null {
  if (isEmptyValue(v)) return '';
  if (typeof v !== 'string') return null;
  const t = v.trim();
  const known = ACTION_NAMES.find(a => a === t.toLowerCase().replace(/[\s-]+/g, '_'));
  return known ?? t;
}
/**
 * Repairs form only. A decision that cannot be identified is never converted to another one:
 * - if the plan holds any action, inputs or missing data, or nothing valid remains, it stays and blocks the plan;
 * - only in a reply-only plan with other valid decisions is it isolated and reported (never silent).
 */
export function normalizeDecisionOutput(raw: unknown) {
  const issues: DecisionIssue[] = [];
  if (!isObject(raw)) return { value: raw, issues };
  if (!Array.isArray(raw['decisions'])) return { value: raw, issues };
  const entries = raw['decisions'].map((entry: unknown, index: number) => {
    if (!isObject(entry)) {
      issues.push({ index, kind: 'invalid', reason: 'عنصر قرار غير قابل للفصل بأمان' });
      return { index, value: entry, valid: false, effect: true };
    }
    const decision = normalizeDecision(entry['decision']);
    const action = actionName(entry['action']);
    const inputs = isEmptyValue(entry['inputs']) ? {} : entry['inputs'];
    const missing = list(entry['missing_data']);
    const conditions = list(entry['conditions']);
    const effect = action !== '' || !isObject(inputs) || Object.keys(inputs).length > 0 || missing === null || missing.length > 0;
    if (!decision || action === null || !isObject(inputs) || missing === null) {
      const reason = !decision ? 'قرار مجهول أو ملتبس؛ لم يُحوّل إلى قرار آخر' : 'حقل تنفيذي بصيغة غير صالحة (action/inputs/missing_data)';
      return { index, value: entry, valid: false, effect, reason };
    }
    const value = { ...entry, decision, purpose: plainText(entry['purpose']), action, inputs, conditions: conditions ?? [], missing_data: missing, expected_result: plainText(entry['expected_result']) };
    const changed = (['decision', 'purpose', 'action', 'inputs', 'conditions', 'missing_data', 'expected_result'] as const).filter(k => JSON.stringify(entry[k]) !== JSON.stringify(value[k]));
    if (changed.length) issues.push({ index, kind: 'corrected', reason: changed.includes('decision') ? `تطبيع إلى «${decision}» دون تغيير المعنى` : `توحيد صيغة: ${changed.join('، ')}` });
    return { index, value, valid: true, effect };
  });
  const anyValid = entries.some(e => e.valid);
  // With an action anywhere in the plan an unknown element may be a prerequisite of it, so it is never separable.
  const replyOnly = entries.every(e => !e.effect);
  const decisions = entries.flatMap(e => {
    if (e.valid) return [e.value];
    if (!isObject(e.value)) return [e.value];
    if (anyValid && replyOnly) {
      issues.push({ index: e.index, kind: 'isolated', reason: `${e.reason ?? 'قرار غير صالح'}؛ الخطة ردّ فقط بلا إجراء فعُزل وسُجّل واستمرت القرارات السليمة` });
      return [];
    }
    issues.push({ index: e.index, kind: 'invalid', reason: `${e.reason ?? 'قرار غير صالح'}؛ الخطة تتضمن تنفيذًا فلم يُتجاهل` });
    return [e.value];
  });
  return { value: { ...raw, summary: plainText(raw['summary']), decisions }, issues: issues.sort((a, b) => a.index - b.index) };
}

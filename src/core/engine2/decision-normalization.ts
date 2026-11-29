import { DECISIONS } from './architecture';
import { canonical } from './normalization';

type Decision = typeof DECISIONS[number];
// Deliberately no generic "الرد", "الموافقة" or "تنفيذ إجراء": those do not identify one decision.
const aliases: Partial<Record<Decision, readonly string[]>> = {
  'بدء إجراء': ['بدأ إجراء', 'البدء في إجراء', 'البدء بإجراء'],
  'استكمال إجراء قائم': ['استكمال الإجراء القائم', 'متابعة إجراء قائم'],
  'الرد بالمعلومات': ['الرد بالمعلومة', 'تقديم المعلومات'],
  'طلب توضيح': ['طلب استيضاح'],
  'طلب معلومات ناقصة': ['طلب بيانات ناقصة', 'طلب المعلومات الناقصة'],
  'عرض اختيارات': ['عرض خيارات', 'عرض الخيارات'],
  'ترشيح منتج أو خدمة': ['اقتراح منتج أو خدمة'],
  'التعامل مع اعتراض': ['معالجة الاعتراض'],
  'تصعيد لموظف بشري': ['تصعيد لموظف بشرى', 'تحويل لموظف بشري'],
  'تأكيد معلومة أو اتفاق': ['تأكيد معلومات أو اتفاق'],
};
export function normalizeDecision(value: unknown): Decision | null {
  if (typeof value !== 'string') return null;
  const matches = DECISIONS.filter(d => [d, ...(aliases[d] ?? [])].some(v => canonical(v) === canonical(value)));
  return matches.length === 1 ? matches[0] ?? null : null;
}
export interface DecisionIssue { index: number; kind: 'corrected' | 'invalid'; reason: string }
/** Never drops a decision or invents action inputs: an invalid dependent element blocks the whole plan. */
export function normalizeDecisionOutput(raw: unknown) {
  const issues: DecisionIssue[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { value: raw, issues };
  const envelope = raw as Record<string, unknown>;
  if (!Array.isArray(envelope['decisions'])) return { value: raw, issues };
  const decisions = envelope['decisions'].map((entry: unknown, index: number) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      issues.push({ index, kind: 'invalid', reason: 'عنصر قرار غير قابل للفصل بأمان' });
      return entry;
    }
    const record = entry as Record<string, unknown>;
    const decision = normalizeDecision(record['decision']);
    if (!decision) {
      issues.push({ index, kind: 'invalid', reason: 'قرار مجهول أو ملتبس؛ لم يُحوّل ولم يُتجاهل' });
      return record;
    }
    if (decision !== record['decision']) issues.push({ index, kind: 'corrected', reason: `تطبيع إلى «${decision}» دون تغيير المعنى` });
    return { ...record, decision };
  });
  return { value: { ...envelope, decisions }, issues };
}
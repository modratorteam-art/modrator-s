import type { ActionDecision, Execution } from './pipeline';

type NextStep = 'تسليم' | 'تمرير' | 'استكمال' | 'إعادة محاولة' | 'تصعيد';
/** Validate the execution receipt, not the wording of the AI's reply. */
export function verifyExecution(result: Execution): Execution {
  if (result.execution_status !== 'نجح') return { ...result, confirmed: false };
  let reason = result.confirmed ? '' : 'لم يتأكد حفظ نتيجة التنفيذ';
  if (result.executed_action === 'create_order') {
    const data = result.resulting_data && typeof result.resulting_data === 'object' ? result.resulting_data as Record<string, unknown> : {};
    const order = data['order'] && typeof data['order'] === 'object' ? data['order'] as Record<string, unknown> : {};
    if (typeof order['id'] !== 'string' || !order['id'] || typeof order['reference'] !== 'string' || !order['reference']
      || !['subtotal', 'shipping_amount', 'total'].every(k => typeof order[k] === 'number' && Number.isFinite(order[k]) && order[k] >= 0)) reason = 'لم يصل سجل طلب محفوظ بمعرفه وقيمه المالية المؤكدة';
  }
  return reason ? { ...result, execution_status: 'فشل', confirmed: false, resulting_data: {}, failure_reason: reason, next_step: 'تصعيد' } : result;
}
export interface RecordExecution extends Execution {
  path: 'action'; steps_trace: string[]; confirmation_note: string;
}
export function buildActionResult(a: {
  decision: ActionDecision; status: Execution['execution_status']; executedAction: string;
  resultText: string; resultingData: Record<string, unknown>; confirmed: boolean;
  confirmationNote: string; failureReason?: string; nextStep: NextStep; ranAction: boolean;
}): RecordExecution {
  return {
    path: 'action', steps_trace: a.ranAction ? ['تحقق', 'إجراء', 'مخرجات', 'تأكيد', ...(a.confirmed ? ['تسليم'] : [])] : ['تحقق', 'مخرجات', 'تأكيد'],
    executed_decision: a.decision.decision, execution_status: a.status, executed_action: a.executedAction,
    execution_result: a.resultText, resulting_data: a.resultingData, confirmed: a.confirmed,
    confirmation_note: a.confirmationNote, failure_reason: a.failureReason ?? 'لا يوجد', next_step: a.nextStep,
  };
}
/**
 * Stage 10 → 11 receipt, built by code from verified results only. The writer is told in data — not by a text
 * check — exactly what was really saved, what stopped and why, and which decisions never ran.
 */
export function executionFacts(execution: { results: Execution[]; skipped: { decision: string; action: string }[]; status: string }) {
  const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  const ran = execution.results.filter(r => r.executed_action !== 'لا يوجد');
  const done = ran.filter(r => r.execution_status === 'نجح' && r.confirmed);
  const order = done.map(r => record(record(r.resulting_data)['order'])).find(o => typeof o['id'] === 'string' && typeof o['reference'] === 'string');
  const created = done.some(r => r.executed_action === 'create_order') && !!order;
  return {
    overall_status: execution.status,
    confirmed_actions: done.map(r => ({ action: r.executed_action, result: r.execution_result })),
    order_created: created,
    confirmed_order: created && order ? { reference: order['reference'], subtotal: order['subtotal'], shipping_amount: order['shipping_amount'], total: order['total'] } : null,
    not_completed: execution.results.filter(r => r.execution_status !== 'نجح').map(r => ({ decision: r.executed_decision, action: r.executed_action, status: r.execution_status, failure_reason: r.failure_reason, next_step: r.next_step, details: r.resulting_data })),
    not_started: execution.skipped.map(d => ({ decision: d.decision, action: d.action })),
  };
}
export const EXECUTION_FACTS_RULE = 'execution_facts هو إيصال التنفيذ الوحيد المعتمد من النظام: لا تذكر تسجيل أو تعديل أو إلغاء طلب أو حجز ولا رقم طلب أو سعر أو إجمالي إلا إذا ورد في confirmed_actions وconfirmed_order. كل ما في not_completed وnot_started لم يتم: وضّح للعميل السبب أو البيانات الناقصة من failure_reason دون ادعاء نجاح أو رقم تقريبي. كلام العميل عن دفع أو تسجيل سابق ادعاء وليس حقيقة مسجلة. expected_result في القرار توقّع وليس نتيجة.';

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
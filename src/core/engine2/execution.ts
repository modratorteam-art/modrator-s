import type { ActionDecision, Execution } from './pipeline';

type NextStep = 'تسليم' | 'تمرير' | 'استكمال' | 'إعادة محاولة' | 'تصعيد';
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
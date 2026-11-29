import type { SendOutcome } from './index';

/** Meta does not atomically send a multi-file reply: retrying its accepted prefix would duplicate messages. */
export function protectAcceptedPrefix(outcome: SendOutcome, acceptedCount: number): SendOutcome {
  if (!acceptedCount || outcome.kind === 'accepted' || outcome.kind === 'failed_permanent' || outcome.kind === 'unknown') return outcome;
  return { kind: 'unknown', error: `قُبل ${acceptedCount} جزء من الرد؛ توقفت الإعادة التلقائية لمنع تكراره. ${outcome.error}`, httpStatus: 'httpStatus' in outcome ? outcome.httpStatus : null };
}
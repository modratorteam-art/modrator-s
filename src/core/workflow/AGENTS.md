# src/core/workflow rules
- A timeout handover stores `conversations.pause_reason = followup_timeout`; the customer's next message auto-resumes (`autoResumeOnReply`) so orders are handled, while any other pause (manual reply, echo, conflict) stays manual; the DB clears the reason on unpause.

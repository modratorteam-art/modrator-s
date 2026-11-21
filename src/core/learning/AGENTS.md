# src/core/learning rules
- Manual learning: choosing an existing active card's title loads it into the form; approval updates that same card in place via `runReuse` (only changed fields, `cardChanges`) and never creates a copy, because duplicate cards caused conflicts.
- Approving a learning card checks the live chat first (`planDelivery` in `src/core/learning/approval.ts`): manual reply after the question → cancel old draft; newer customer message → cancel and re-run the engine on it; else send. Stale held drafts confused customers.

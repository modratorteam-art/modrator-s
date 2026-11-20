# src/core/learning rules
- Manual learning: choosing an existing active card's title loads it into the form; approval updates that same card in place via `runReuse` (only changed fields, `cardChanges`) and never creates a copy, because duplicate cards caused conflicts.

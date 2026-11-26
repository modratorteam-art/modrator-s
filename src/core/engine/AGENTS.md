# Reply engine rules

- The 7-stage reply engine lives in `src/core/engine/` (pure, tested) and runs from `src/lib/reply-engine.server.ts` inside `processEvent`; each AI stage uses the owner's prompt verbatim, Stages 1–3 read active entries exclusively from `merge_info_entries` (صفحة دمج المعلومات, never `guidance_cards`), Stage 6 reads tone/style from `system_settings` only, and Stage 7 persists the 17-field `conversation_state` on `engine_events.payload`.

# Reply engine rules

- The 7-stage reply engine lives in `src/core/engine/` (pure, tested) and runs from `src/lib/reply-engine.server.ts` inside `processEvent`; each AI stage uses the owner's prompt verbatim, Stages 1–3 read active entries exclusively from `merge_info_entries` (صفحة دمج المعلومات, never `guidance_cards`), Stage 6 reads tone/style from `system_settings` only, and Stage 7 persists the 17-field `conversation_state` on `engine_events.payload`.
- AI stages 1, 4, 6 use the owner's saved System Prompt from `reply_engine_prompts` (edited on `/app/reply-process`), else the built-in `STAGEn_PROMPT`; the fixed OUTPUT FORMAT line is always appended so parsing never breaks. Stage descriptions for that page live in `src/lib/reply-process.ts` — update them when a stage changes.

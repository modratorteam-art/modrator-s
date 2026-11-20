# Core engines

Engine logic lives here, never inside UI components.

- `intent/` — Intent Engine (phase 3, implemented). Provider-agnostic; append-only evaluation history.
- `workflow/` — Workflow Engine (phase 3, implemented). Deterministic; registered actions/conditions only; versioned definitions.
- `response/` — Response Engine (phase 3, implemented). Decides mode and verified sources; never sends.
- `ai/lovable.server.ts` — Lovable AI adapter (server-only) for intent + reply writing.
- `channels/` — Channel Adapters: Messenger, WhatsApp (phase 4, not implemented).
- `billing/` — Usage & Billing (phase 4, not implemented).

Orchestration (event → intent → workflow → reply/human → record) is in `src/lib/engine.server.ts`, called via `src/lib/engine.functions.ts`.

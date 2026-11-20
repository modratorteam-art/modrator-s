# Registry rules

- Stage 1 (`planData`) sees only `registryIndex()` plus card/item ids, never values; `validatePlan` rejects unregistered ids; `src/lib/retrieval.server.ts` fetches only requested fields scoped to the conversation; plan + statuses log to `guidance_decisions.data_status.two_stage` (no new table). Stage 1 failure falls back to `collectSources` so replies never stop.
- Custom form fields exist for every scope in `FIELD_SCOPES`; item/variant values keep their tables, other scopes use `record_field_values`. Forms use `useCustomFields(scope, id)`; `field_key` is always `generateFieldKey()`, never typed, to avoid collisions.

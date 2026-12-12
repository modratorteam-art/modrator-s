# Roadmap
## Current request — Dafter order-write authorization
- [ ] Request `orders:write` and bind OAuth approval to the active workspace installation
- [ ] Show when an older connection needs reauthorization and block order sending without the scope
- [ ] Run focused scope/outbox tests and verify the build; real Dafter reauthorization remains a user action
## Current request — remove scheduled maintenance
- [x] Remove Vercel schedule and obsolete maintenance endpoint while preserving event-driven hooks
- [x] Replace schedule expectations and update deployment instructions and architecture rules
- [x] 134 maintenance/Dafter regression tests passed; removed endpoint returns 404; build OK
## Current request — non-matching reference items 1–5
- [x] Verify the five target rows across all 8 workspaces and preserve their original content
- [x] Update only non-matching items 1–5 with the approved four-field evidence and statuses
- [x] Test workspace isolation, unchanged sections, idempotency and later merchant edits in PGlite
- [x] Verify 40 persisted rows and run the full suite: 494 tests passed in 70 files
## Current request — Dafter DLQ and reference items 16–20
- [x] Inspect the current outbox settlement path and preserve items 16–19 without code changes
- [x] Quarantine events after 8 attempts or fatal HTTP 400/401/403/404/422 responses
- [x] Add and run focused DLQ tests plus the full Dafter integration suite: 117 tests passed in 12 files
- [x] Update only ours-section reference items 16–20 with verified evidence, preserving original text
- [x] Verify 40 persisted rows across 8 workspaces, idempotency, build status, and close each task explicitly
## Current request — reference items 11–15
- [ ] Verify current Dafter tests, database structures and original four-field contents
- [ ] Update only ours-section items 11–15 in all existing workspaces, preserving original information and recording evidence
- [ ] Verify persisted values, workspace isolation and reference-page readback
- [ ] Run regression suite and report tested internal readiness separately from production dependencies
## Current request — implement Dafter plan improvements
- [x] Configure authenticated Vercel maintenance every ten minutes; document deployment prerequisites
- [x] Add workspace-scoped product/variant mapping management in integrations
- [x] Add bounded, idempotent administrative historical-order backfill without rebuilding existing events
- [x] SQL, maintenance, schedule and transport regressions: 50 tests passed; current build OK
- [ ] Signed-in mapping save/read and backfill UI — blocked: user-managed Supabase cannot mint a preview session; signed-out mobile/desktop redirects passed
- [x] Production schedule activation cancelled by owner: use inbound/outbound event-driven maintenance only
## Dafter integration — reference items 6–10
- [ ] Capture immutable order snapshots and signed event envelopes
- [ ] Map catalog identities and validate financial/status transformations
- [ ] Reject stale inbound changes and enforce installation/workspace isolation
- [ ] Verify mock and database lifecycle, repair affected regression tests
- [ ] Update only the populated reference workspace with verified implementation evidence
## Dafter integration — first five reference items
- [ ] Repair outbox status constraint and recover the specified expired event
- [x] Scheduled maintenance superseded by owner: preserve inbound/outbound event-driven maintenance only
- [ ] Implement safe vault rotation with historical-key recovery and tests
- [ ] Verify optional installation identity and nullable delivery-zone payloads
- [ ] Run mock lifecycle/database tests and update reference items with evidence
## Architecture → live reply engine (phased, gated)
- [x] Phase 1: deterministic claim verifier, intent validation, blocker/non-blocker nodes (src/core/runtime)
- [x] Phase 2: G-stage dependency plan, pre-send human lock, action idempotency (architecture_action_executions)
- [x] Phase 3: publish gate (one published version, audit) + sandbox simulator on the architecture page
- [x] Phase 4: unit tests for the critical rules
- [x] Phase 5: live runtime wired into the webhook worker (owner approved)
- Deferred outside scope: existing-order modifications/cancellations (K09–K10)
- [x] Keep product follow-ups in product context instead of treating objections to the bot as complaints
- [x] Carry the latest 10 customer/system messages into intent, catalog matching and reply drafting

## Store policies and response style
- [x] Free-text policies page and region shipping-price form
- [x] Response style in settings
- [x] Feed saved policies/prices/style into sandbox and live replies
- [x] Regression tests: 37 passed; protected route redirects correctly
- [ ] Authenticated save/read UI checks — blocked: external Supabase cannot mint a preview session

## Conversational order creation
- [x] Collect and validate order details across separate messages, retaining the chosen product/variant
- [x] Save a complete order atomically with approved catalog/shipping prices and duplicate protection
- [x] Send missing-field questions and saved-order summaries; support no-write sandbox state
- [x] 63 regression checks; real AI sandbox conversation + temporary DB order save/read/reuse passed, test rows removed
- [ ] Signed-in sandbox/order UI check — blocked: user-managed Supabase cannot mint a preview session
- [ ] Owner supplies shipping region prices — none are currently saved; unknown shipping hands off without inventing fees

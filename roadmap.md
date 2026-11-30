# Roadmap
## Architecture → live reply engine (phased, gated)
- [x] Phase 1: deterministic claim verifier, intent validation, blocker/non-blocker nodes (src/core/runtime)
- [x] Phase 2: G-stage dependency plan, pre-send human lock, action idempotency (architecture_action_executions)
- [x] Phase 3: publish gate (one published version, audit) + sandbox simulator on the architecture page
- [x] Phase 4: unit tests for the critical rules
- [ ] Phase 5: pilot gate — wire runtime into the live webhook worker (waits on owner sandbox testing + approval)
- [ ] Customer profile (G08), shipping/policy facts and order actions (K08–K10) in the runtime
- [x] Keep product follow-ups in product context instead of treating objections to the bot as complaints
- [x] Carry the latest 10 customer/system messages into intent, catalog matching and reply drafting

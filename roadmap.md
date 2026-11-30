# Roadmap
## Current request: remove the current customer-reply architecture completely
- [ ] Remove its pages, navigation entries and components
- [ ] Remove engine code (eleven-stage engine, guidance cards, reply conditions, record actions, queue/debounce) and unlink channels/chat from it
- [ ] Drop its tables, functions and settings columns (needs owner approval of the destructive migration)
- [ ] Delete the store-owner assistant page, code and conversation tables (owner confirmed)
- [ ] Delete test conversations, their messages and test customers (owner confirmed)
- [ ] Preserve standalone Facebook comment welcome replies; remove their engine dependencies
- [ ] Verify build, tests and that inbound storage + manual reply still work; update AGENTS.md and memory

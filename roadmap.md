# Roadmap
## Current request: remove the current customer-reply architecture completely
- [ ] Remove its pages, navigation entries and components
- [ ] Remove engine code (eleven-stage engine, guidance cards, reply conditions, record actions, queue/debounce) and unlink channels/chat from it
- [ ] Drop its tables, functions and settings columns (needs owner approval of the destructive migration)
- [ ] Smart assistant page — waiting on owner's answer (delete or keep without reply diagnosis)
- [ ] Test conversations — waiting on owner's answer
- [ ] Facebook comment auto reply — waiting on owner's answer
- [ ] Verify build, tests and that inbound storage + manual reply still work; update AGENTS.md and memory

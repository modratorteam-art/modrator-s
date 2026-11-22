# Roadmap
## Current request: unified knowledge retrieval
- [x] Index every active guidance title plus policy/offer titles, items, variants and fields
- [x] Replace restrictive Stage-1 planning instructions
- [x] Retrieve requested cards fully and deliver them directly to Stage 2
- [x] Remove legacy situation-only filtering from the successful two-stage path
- [x] Verify existing cards and secure title-first save/learning paths
- [x] Run automated suite and real price-question acceptance flow; report closure or blockers

- [x] Custom form fields for every form (item, variant, customer, order, guidance, offer, faq)
- [x] field_key auto-generated, never typed by the user
- [x] Apply migration 20261119183000_universal_form_fields.sql on the external Supabase
- [ ] Remove conflict controls from manual-learning candidates
- [ ] Add conversation conflict notes with editable responses and safe resolution
- [ ] Detect and persist Stage-2 AI source conflicts; test the resolution flow
- [x] Product picture upload (device / drag & drop / camera), stored as relative storage paths
- [x] Single active product auto-links to every conversation (no "which product?" question)
- [x] Conversational order taking: collect 5 details, price from catalog + shipping, save order, then confirm
- [x] Owner/admin full manual order editing (lines, recipient, address, shipping, notes, auto totals)
- [x] Customer edits own order from chat only before it ships; shipped orders get a fixed "already shipped" reply
- [x] Orders CSV download + CSV upload that bulk-updates order statuses (preview before applying)
- [x] Meta pixel (Conversions API): per-store pixel settings, send placed/delivered/returned orders, add "returned" order status

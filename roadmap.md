# Roadmap
## Current request: owner-facing AI assistant (uploaded implementation guide)
- [x] Assistant sidebar/header access, Egyptian Arabic persona, full scoped context, and product→card→new-card hierarchy were already present
- [ ] Rename the chat page and stabilize its chat layout, bubbles, typing indicator, scrolling and image attachment
- [ ] Add one-click prefilled edits for existing guidance cards and safe navigation to the suggested product
- [ ] Run focused tests, type checks and inspect the current build status

## Current request: customer identity + Facebook comments + store-owner assistant
- [x] Real customer names (WhatsApp phone-first, Messenger name from Meta) with auto-heal
- [x] Facebook post comments: public reply + private Messenger reply, once per comment
- [x] "استفسارات النظام" assistant: read-only account inspection, screenshots, diagnosis, suggested card pre-fill
- [ ] Live check of comment replies — blocked: needs the page reconnected with the new comment permissions on the published site
- [ ] Signed-in visual check of the assistant screen — blocked: external Supabase cannot mint a preview session
## Current request: reference-inspired card forms
- [x] Unify guidance, learning, offers and policies with a soft floating card over the site background
- [x] Start all parts collapsed and keep the title, close and non-sticky approval area inside the card
- [x] Verify existing section interactions (3 tests) and desktop/mobile rendering of the shared real components
- [ ] Verify authenticated card pages in-place — blocked: external user-managed Supabase cannot mint a preview session; needs user sign-in

## Current request: customer AI decision loop and learning-card conflicts
- [ ] Audit only the active AI prompts and their connected data/tool/action paths; map current coverage and gaps before implementation
- [ ] Report existing, incomplete, missing, preserved, and technically conflicting behavior before code changes
- [ ] Implement the specified compatible prompt/data/action and learning-conflict changes without changing unrelated UI or existing capabilities
- [ ] Test the concrete reply, retrieval, action, pause/resume, learning approval, and conflict scenarios; record any unavailable live checks
- [ ] Close the task as COMPLETED / CLOSED only after verified completion, or state the exact remaining blockers

## Current request: unified knowledge retrieval
- [ ] Inspect the uploaded AI/customer-response and manual-learning conflict specification against current flows before code changes
- [ ] Identify requirement conflicts with existing safety, authorization, and delivery invariants; preserve any mandatory safeguards
- [ ] Implement only compatible, specified changes across the relevant engine, retrieval, actions, learning approval/conflict, orders, and tests
- [ ] Run focused tests and verify the affected flow; report exact completed, partial, and unimplemented items with status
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

# Roadmap
## Current request: repair subsection identifiers
- [x] Generate and reuse subsection identifiers within each section in card processing and the editor
- [x] Backfill missing identifiers and enforce named subsections at save time; live database reports zero missing ids
- [x] Run 30 focused tests (all passed) and inspect the preview build (OK)
- [ ] Signed-in editor verification — blocked: user-managed authentication cannot mint a session; browser redirects to /auth

## Current request: remove standalone card-processing instructions page
- [x] Remove the standalone page, sidebar link and its dedicated data module
- [x] Keep prompt storage and editing exclusively connected to the architecture page; update missing-prompt guidance
- [ ] Run focused regressions and verify removed route plus architecture availability

## Current request: guidance-card architecture page matching reply architecture
- [x] Inspect the reference page and actual seven-stage card pipeline
- [x] Add matching architecture view, authenticated reads and existing prompt save integration without changing processing
- [x] Verify 25 tests: card processing, architecture reads, scoped prompts and cache refresh
- [ ] Signed-in visual and save/read-back check — blocked: external user-managed Supabase cannot mint a preview session; desktop/mobile both redirect to /auth without runtime errors
- [x] Status: IMPLEMENTED / automated tests passed; final live verification remains blocked, not formally CLOSED

## Current request: Stage 4 conversation/database discrepancy output
- [ ] Add the named output to the Stage 4 prompt, fixed JSON format, parser and architecture page
- [ ] Propagate a non-empty discrepancy to the final-reply input so the customer is alerted to correct the information
- [ ] Test the exact output name, «لا يوجد» empty state, saved-prompt behavior and final-reply propagation; verify the preview build

## Current request: additive Stage 2 customer and order data
- [x] Preserve existing records and add recorded customer plus latest open and closed orders, including order lines
- [x] Pass the additions through the unchanged Stage 3 unified file to Stage 4 without changing prompts, decisions or reply guards
- [x] Verify scoped selection, missing records, existing output preservation and Stage 4 input: 23 focused tests passed; preview build OK
- [x] COMPLETED / CLOSED: additions only; real customer delivery was not exercised (AI and database reads mocked in integration tests)

## Current request: repair card approval stopping at classification
- [x] Inspect only the failed run, saved stage prompts and connected parsers
- [x] Adapt classification and decision parsing to saved prompt output without changing prompts
- [x] Test preservation of data, review safety and the complete processing sequence — 18 tests passed; preview build OK
- [x] COMPLETED / CLOSED: parser repair and automated verification; no saved prompts, old runs or official data changed
- [ ] Signed-in approval on the real card — blocked: user-managed Supabase cannot mint a preview session; browser redirects /app/guidance to /auth without runtime errors

## Current request: seven-stage guidance card processing
- [x] Connect saved prompts 2/3/5/7 verbatim and persist the seven-stage run
- [x] Execute and read back create/update/ignore/conflict/review decisions in code
- [x] Connect the card editor, live persisted progress, saved reports and per-card history
- [ ] Run processing tests and verify a signed-in full cycle with the existing prompts

## Current request: repair store-owner conversation diagnosis
- [x] Exclude test conversations from focused matching and validate screenshot votes before selection
- [x] Prioritize recorded cancellation/handover causes and re-investigate disputed diagnoses; preserve saved-report facts on reload
- [x] Run inquiry regression tests (80 passed) and inspect preview build (OK); read matching, reports, history, delivery/engine/cron and test-delivery DB guards without modifying settled records
- [ ] Signed-in end-to-end assistant check — blocked: user-managed Supabase cannot mint a preview session; browser confirms redirect to /auth, no runtime errors

## Current request: owner-facing AI assistant (uploaded implementation guide)
- [x] Assistant sidebar/header access, Egyptian Arabic persona, full scoped context, and product→card→new-card hierarchy were already present
- [x] Rename the chat page and stabilize its chat layout, bubbles, typing indicator, scrolling and image attachment
- [x] Add one-click prefilled edits for existing guidance cards and safe navigation to the suggested product
- [x] Remove the extra page title block so the chat occupies the available screen height; keep mobile history access visible
- [x] Run focused tests and inspect the current build status: 10 inquiry tests passed; build OK
- [ ] Signed-in visual check — blocked: local preview redirects to sign-in and auth status is external_unmanaged
- [x] Task status: COMPLETED / CLOSED with the signed-in visual-check limitation recorded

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

## Current request: cleanup of old architecture (no new build)
- [x] Phase 1: removed retired hand-built flows pages, their editor server functions/hooks and item "linked flows" list (managed follow-up flow kept)
- [ ] Remove policies, manual learning, old situation/registry routing — waiting on owner: removing them stops automatic replies until the new engine exists
- [ ] Drop old tables (guidance_situations, account_policies, learning_cases, flow_versions) — after the step above, with a backup

## Current request: 7-stage reply engine
- [x] Stage 1 (owner prompt), Stages 2–3 (fetch + unified file)
- [x] Stages 4–7 (owner prompts verbatim + Stage 5 execution + Stage 7 17-field state)
- [ ] Build dedicated Information Merge Page (صفحة دمج المعلومات) with exact 3-group schema (تعريف المعلومة، ضوابط الاستخدام، إعدادات المعلومة)
- [ ] Remove all improvised workarounds (guidance_cards borrowing in Stages 1–3, pickStyleCards regex in Stage 6, pass-through check bug in Stage 5) and wire engine directly to the Merge Info Page and tone/style card

## Current request: guidance card processing architecture (7 stages, uploaded file)
- [x] Stage 1: card input = name + content; outputs original text, card id, creation time, version (bumped on edit)
- [ ] Stage 2 (AI) — blocked: waiting for the owner's System Prompt
- [ ] Stage 3 (AI) — blocked: waiting for the owner's System Prompt
- [ ] Stage 4 (code) matching file — after stage 3
- [ ] Stage 5 (AI+code) — blocked: waiting for the owner's System Prompt
- [ ] Stages 6–7 execution + result report, full-cycle test

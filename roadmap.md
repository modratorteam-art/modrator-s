# Roadmap
## Current request: approved end-to-end governance and latency repair
- [ ] Normalize only meaning-preserving decision variants before validation; block influential malformed outputs and record issues
- [ ] Reduce duplicated context without losing customer texts, audio transcripts or necessary image meanings
- [ ] Audit all eleven stages, scoped record writes, retry safety and Meta delivery/consecutive-message boundaries; repair related gaps
- [ ] Run regression and comparable local measurements; report actual results separately from live-provider targets
- [ ] Live authenticated AI/customer-delivery verification — requires an available authorized session; never send unsolicited customer messages

## Current request: current-question nomination and rejected-card clarification
- [x] Separate product scope from trigger names and prioritize the current message plus Stage 1 request fields in default/saved nomination instructions
- [x] Keep Stage 8 per-card conditions and conditionless approval unchanged; force a no-action clarification if every nomination is rejected
- [x] 120 focused tests passed: current-request transport, separate product scope, rejection-to-clarification, mixed approvals and existing order-record path; preview build OK and public page renders without runtime errors
- [ ] Live AI nomination and customer-send verification — blocked: user-managed Supabase cannot mint an authenticated test session; AI responses and persistence were mocked in integration tests, and no customer message was sent

## Current request: reply failures and conversation alerts
- [x] Allow explicit pause reasons in the live database without changing access rules
- [x] Check handover persistence, route missing information to held drafts, and verify selected files exist
- [x] Show actionable alerts inside the affected chat and its relevant section only
- [x] Run focused engine/server regressions and verify the live pause-reason constraint; preview build OK
- [ ] Signed-in chat alert and real customer delivery verification — blocked: user-managed Supabase cannot mint a preview session

## Current request: Engine2 Stage 8 approval recovery
- [x] Repair card-id matching and reject incomplete, ambiguous or non-matched conditions safely
- [x] Isolate approval failures, preserve later stages and harden default/saved approval prompts
- [x] Run requested pipeline tests and focused regressions; verify build status
- [ ] Live signed-in customer reply verification — blocked: user-managed Supabase cannot mint a session; full pipeline recovery verified with mocked AI/read/execution dependencies

## Current request: adopt the eleven-stage engine exclusively (uploaded execution brief)
- [ ] Explain who forms the latest customer-conversation update and at which stage
- [ ] Phase 1: remove specified retired tables/functions and constrain engine selection to engine2/off
- [ ] Phase 2: route incoming messages and comments exclusively through executeEngine2
- [ ] Phase 3: remove retired core/services and reconnect shared record execution and assistant sources
- [ ] Phase 4: remove retired routes/navigation and simplify the single engine toggle
- [ ] Phase 5: run retained-engine regressions, inspect preview and update architecture rules

## Current request: separate reply architecture pages and remove standalone operation
- [x] Keep architecture, guidance cards and reply conditions as separate pages without cross-page embedded navigation
- [x] Remove standalone run creation, execution, manual delivery, history reads and history UI; retain automatic pipeline storage and execution
- [ ] Run automatic-engine regressions and verify architecture rendering and route availability

## Current request: ten engine architecture and order changes
- [x] Show actual post-stage-11 validation, persistence and delivery separately; no invented stage or legacy state writer
- [x] Constrain customer type and conversation classification to scoped reply conditions; clarify six information outputs
- [x] Rename conversation category and classify order lifecycle independently from AI visibility; shipped stays active (owner confirmed)
- [x] Limit customer orders to latest active and latest closed; remove related_index by direct source wiring; mapping in docs/engine2-source-mapping.md
- [x] Preserve and test AI/code/final tables; fetch names-and-ids index at nomination only
- [x] 108 focused tests passed; live enum/trigger/backfill verified with zero mismatches; build OK; isolated real inspector renders at 360×740 and 1440×1000 without overflow or browser errors
- [ ] Authenticated save/AI run/customer delivery check — blocked: user-managed Supabase cannot mint a session; real page redirects to /auth. 23 pre-existing database security findings were not changed by this request.

## Current request: multimodal independent reply engine
- [ ] Add criterion and action-with-reply fields with scoped persistence and read-back
- [ ] Support typed text, images and recorded/uploaded audio in conditions, cards, independent runs and final replies
- [ ] Carry media understanding and provenance through all eleven stages and send only explicitly selected approved reply assets
- [ ] Run focused regressions, inspect the preview, and verify live schema/read-back; signed-in/live provider checks require an available session

## Current request: independent eleven-stage automatic reply engine
- [x] Add on/off controls to both architecture pages and enforce one active reply engine per workspace, including real inbound routing
- [x] Inspect existing independent architecture definitions, orchestration and scoped run/step/prompt storage
- [x] Complete component traces and connect editable Guidance Cards 2 + Reply Conditions pages
- [x] Add visual architecture inspector, prompt editing and persisted live results without replacing existing engines
- [x] Test pipeline ordering, parallel groups, scoped retrieval, truthful execution and selected-engine inbound routing — 51 tests passed; preview build OK
- [x] Verify real inspector components at 360×601 and 1440×1000 using isolated test data; seven extractors, three reads and prompt editing work without page overflow
- [ ] Verify signed-in create/save, actual AI run and customer delivery end-to-end — blocked: external user-managed Supabase cannot mint a session; all four protected pages redirect to /auth without runtime errors

## Current request: edit all execution report data and media
- [x] Add per-field save/cancel editing for every execution report field, preserving unrelated data
- [x] Add image/audio upload, recording and attachment removal with explicit save/cancel
- [x] Run report/media/save regressions: 40 tests passed; preview build OK
- [ ] Signed-in save/read-back and visual verification — blocked: user-managed Supabase cannot mint a session; desktop/mobile both redirect to /auth without runtime errors

## Current request: information matching, processing progress and semantic retrieval
- [x] Normalize information references (full id, bare id, unambiguous name) and preserve immutable database identifiers on updates
- [x] Show the six real processing stages for merge-information reprocessing and new input, with truthful outcome notifications
- [x] Apply original-information active/inactive rules only after successful execution
- [x] Add semantic naming and exclusion rules to the saved Stage 3 prompt without changing its outputs or pipeline order; live prompt read-back confirmed
- [x] Improve the Stage 1 retrieval index with section > subsection > customer situation names only
- [x] Add focused tests for all requested rules and run regressions — 76 tests passed, including a complete reprocessing cycle; preview build OK
- [ ] Signed-in visual processing and real AI output verification — blocked: user-managed Supabase cannot mint a preview session; automated processing uses mocked AI/database writes and the live prompt was read back only

## Current request: execution report collapsed by default
- [x] Inspect execution report only — currently always visible inside the information card
- [x] Wrap report in a closed-by-default disclosure card; preserve information-name editing
- [x] Run focused regression tests and inspect preview build — 4 tests passed; build OK
- [x] COMPLETED / CLOSED: execution report is a closed-by-default disclosure card; existing name editor preserved; signed-in visual verification remains unavailable
- [ ] Signed-in visual verification — blocked: user-managed authentication cannot mint a preview session

## Current request: human guidance and execution report
- [x] Inspect card interior: two sections exist, execution remains a read-only form and name editing is missing
- [x] Rename human explanation to human guidance and render execution data as a report with only information-name editing
- [x] Test name saving, cancellation, empty-name rejection and read-only report access — 4 tests passed; preview build OK
- [x] COMPLETED / CLOSED: two internal sections, human guidance naming, execution report and information-name-only editor implemented; live account verification remains unavailable
- [ ] Signed-in save/read-back verification — blocked: user-managed authentication cannot mint a preview session

## Current request: show only information-name cards
- [x] Inspect only the merge-information page: outer section/subsection grouping still present; individual cards already implemented
- [x] Remove outer grouping and show information-name cards directly, preserving details and data
- [x] Run focused existing tests and inspect the preview build — 2 tests passed; build OK
- [x] COMPLETED / CLOSED: removed outer section/subsection presentation; individual information-name cards and their existing details preserved
- [ ] Signed-in visual check — blocked: user-managed authentication cannot mint a preview session

## Current request: merge-information cards to two layers
- [x] Flatten each card from three layers to two: card header, then one body holding the human explanation and the executive fields
- [x] Run focused tests and inspect the build (2 passed, build OK)
- [ ] Signed-in visual check — blocked: user-managed Supabase cannot mint a preview session

## Current request: repair merge-information presentation
- [x] Restore all original executive fields in a structured read-only form
- [x] Convert structured notes to colloquial human descriptions without raw JSON or internal metadata
- [x] Contain long text and restore calm, consistent card styling and action placement
- [ ] Run focused tests, verify mobile/desktop overflow in the preview, and inspect the build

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

## Current request: retire legacy guidance cards
- [ ] Remove legacy page, editor, data access and assistant links; preserve merge-information cards
- [x] Legacy table and obsolete columns already removed by the existing migration; no additional data deletion
- [ ] Decouple processing runs and media from the deleted table; update inquiry sources
- [ ] Run regressions and inspect preview
- [ ] Verify signed-in processing and read-back through the UI

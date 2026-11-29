<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

# Project rules

- Workspace data is isolated by RLS via `is_workspace_member`/`has_workspace_role` security-definer helpers; never rely on UI hiding.
- Per-system records carry a `system` column (`public.business_system`); system metadata lives only in `src/lib/systems.ts`.
- Data access lives in `src/lib/*` hooks/queries; components never query tables directly.
- Future engines live under `src/core/` and stay type-only until their phase is implemented — no fake implementations.
- Signup trigger `handle_new_user` creates profile + owner workspace; keep it in sync when adding required profile fields.
- Wallet/usage/delivery/channel tables are read-only to the browser; all writes go through server functions or `wallet_post` (idempotency key per operation).
- AI billing is EGP-only in `ai_accounts`/`ai_ledger` (legacy USD `wallets` untouched): every paid AI call goes through `billedAiCall` (hold → call → settle on provider-reported tokens, else release); money math lives in SQL (`ai_hold`/`ai_settle`/`ai_release`) mirrored by pure `src/core/billing/pricing.ts` — change both together.
- Platform finance admin is `user_roles.platform_admin` (checked via `is_platform_admin()`), separate from workspace roles; `/admin/*` pages and their server functions verify it server-side.
- Intent engine outputs evaluations + signals only (never sends or routes); flows consume signals via condition fields, and every evaluation records `INTENT_RULES_VERSION` — bump it when rules/prompt change so history stays traceable.
- Workflow runtime logic is pure in `src/core/workflow` (tested); `engine.server.ts` only persists and applies effects in order, stopping at the first failure.
- Reply sources are exactly four: product/service page (item, variants, item_knowledge), guidance cards, conversation history (context only, never authority) and the customer's own records (`customer` source); `allowedReplySources` gates generation and citations. Manual replies/learning_cases are never read into generation (history only).
- Test conversations carry `is_test` on conversations/customers (immutable); real lists/stats filter it out, `deliverDraft` simulates instead of sending, and a DB trigger blocks real deliveries for them.
- Hand-built flows are retired: follow-up (wait/reminder/handover) comes from `system_settings.followup_settings`, which generates one hidden `flows.managed` flow via `buildFollowupFlow`; old flows are archived with `migrated_at` (never deleted) so the move can be undone.
- Open conversations (real + test) render full-screen via `src/components/app/chat.tsx` with no app sidebar; the layout skips the sidebar for `$id` chat routes so the chat owns the viewport.
- Outbound attachments live on `reply_drafts.attachments`; delivery sends each media item via `adapter.sendMedia` before the text and stops at the first failure.
- Guidance media uses private `chat-media` paths scoped by workspace and system; selected positive assets accompany validated answers, negative examples never send, and media identity participates in card deduplication/conflicts.
- Guidance cards combine: every card whose detected situation fits applies; identical instructions dedupe; contradictions resolve by priority (specific > general, explicit action > inferred intent), equal priority unresolved → escalate. The conversation's current item is re-detected each message (`resolveCurrentItem`), and price needs without an identified item force a clarifying question (`priceNeedsItem`) — engine-wide, never per-card hacks.
- Order/booking status inquiries bypass AI writing: `src/core/response/status.ts` (pure, tested) answers from the live record of the channel-verified customer with a fixed template, else hands over; history is never a status source and no action is ever claimed.
- Each workspace has one immutable `workspaces.system` chosen at creation (signup metadata or `create_workspace` RPC); the active system always derives from the active workspace (`set_active_workspace`), and the UI never shows or switches system names.

- UI-entered secrets are sealed via `vault.server.ts` (master key in service-role-only `platform_vault`) so any host can decrypt; legacy boxes re-seal on read.
- Page tokens come only from the in-app Facebook flow, encrypted per connection in `channel_credentials`; never a shared env page token.
- Meta (Messenger/WhatsApp) platform secrets are entered in `/admin/meta`, stored AES-GCM encrypted in `meta_settings` (columns not granted to `authenticated`), read server-side via `metaSecret` (DB first, env fallback); the browser only ever gets set/source/last4/date.
- Host moves need no external dashboards: `/admin/meta` captures the admin's current public site as `public_base_url` and re-points Meta webhooks via the Graph API (`syncMetaBaseUrl`); the OAuth callback logs every outcome with a specific reason to `meta_admin_audit` (no secrets) and tolerates repeat hits, because blind "invalid link" errors were undiagnosable.
- Real conversations auto-close `AUTO_CLOSE_MS` post-reply (`closeIdleConversations`, run on webhook hits + cron); needs_human/paused never close, and a new inbound reopens the latest conversation instead of creating one. Inbound shows a best-effort typing indicator (`showTyping`) before the engine runs.
- WhatsApp rules are pure in `src/core/channels/whatsapp.ts`; host-move steps in `docs/hosting-migration.md`.
- Brand images are repo files in `src/assets/brand` bundled via imports in `src/lib/brand.ts` (favicon stays in `public/`) (never CDN/asset pointers) so they survive host or database moves; uploaded files store bucket paths only, never full URLs.
- Repetition is pure in `src/core/response/repetition.ts`; guard before AI/workflows using persisted chronological messages excluding the current inbound, and hold through the existing conversation pause plus a held draft (no held status enum).
- Intent reuse lives in `src/core/intent/reuse.ts`; persist its content fields, but never replay transition signals.

- The eleven-stage engine in `src/core/engine2` is the only automatic reply architecture; incoming messages/comments use `executeEngine2`, scoped cards/conditions and a revision-fenced on/off switch.
- Customer identity is pure in `src/core/channels/identity.ts` (WhatsApp: "+phone - profile name", phone stored in `phone`; Messenger: Meta name capped at 3.5 s, else a temporary label) and is auto-healed on each inbound; a failed lookup never blocks ingestion.
- Facebook post comments arrive on the Messenger webhook (`feed`) and are handled by `src/lib/comments.server.ts`: one `facebook_comment_events` row per comment id, page's own comments ignored, public reply + Meta private reply whose text is the engine's auto-approved draft else a welcome/products message; `feed` is subscribed only when the engagement permissions were granted, so messaging never breaks.
- The store-owner assistant (`/app/system-chat`) is read-only: account reads go through the caller's RLS client filtered by workspace + system (`system-inquiry.server.ts`), it writes only its own chat tables (assistant rows server-side), and a suggested card only pre-fills the normal card editor for the owner to save.
<!-- AGENT-MEMORY:BEGIN -->
- Webhooks only verify, store the event row and ACK; processing runs after the response via `afterResponse` (Cloudflare waitUntil, inline fallback) and maintenance (`recoverDue`) runs from the cron route + throttled after each inbound, so slow AI/Meta calls never trigger Meta retries. Auto replies are cancelled before sending if a newer inbound exists (`core/response/stale.ts`).
<!-- AGENT-MEMORY:END -->
- The sidebar "last update" line reads the GitHub repo's latest push (repo `pushed_at` vs latest commit, Lovable bots vs external) through the GitHub connector in `repo-update.functions.ts`, polled each minute; the repo is auto-detected (most recently pushed repo of the connected account whose `supabase/config.toml` has this project's backend id, re-detected every few minutes), because pushes can come from Lovable or any external tool and moving the code must need no settings.

- Engine2 cards may have no conditions; those auto-approve at stage 8 (owner asked for optional conditions).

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

- Order copying uses the pure `orders-copy.ts` formatter and workspace/system-scoped custom-field reads in `operations.ts`; it copies saved business data without modifying orders or exporting internal integration identifiers.

- Workspace data is isolated by RLS via `is_workspace_member`/`has_workspace_role` security-definer helpers; never rely on UI hiding.
- Per-system records carry a `system` column (`public.business_system`); system metadata lives only in `src/lib/systems.ts`.
- Data access lives in `src/lib/*` hooks/queries; components never query tables directly.
- Signup trigger `handle_new_user` creates profile + owner workspace; keep it in sync when adding required profile fields.
- Wallet/usage/delivery/channel tables are read-only to the browser; all writes go through server functions or `wallet_post` (idempotency key per operation).
- AI billing is EGP-only in `ai_accounts`/`ai_ledger` (legacy USD `wallets` untouched): every paid AI call goes through `billedAiCall` (hold → call → settle on provider-reported tokens, else release); money math lives in SQL (`ai_hold`/`ai_settle`/`ai_release`) mirrored by pure `src/core/billing/pricing.ts` — change both together.
- Platform finance admin is `user_roles.platform_admin` (checked via `is_platform_admin()`), separate from workspace roles; `/admin/*` pages and their server functions verify it server-side.
- Open conversations (real + test) render full-screen via `src/components/app/chat.tsx` with no app sidebar; the layout skips the sidebar for `$id` chat routes so the chat owns the viewport.
- Outbound attachments live on `reply_drafts.attachments`; delivery sends each media item via `adapter.sendMedia` before the text and stops at the first failure.
- Each workspace has one immutable `workspaces.system` chosen at creation (signup metadata or `create_workspace` RPC); the active system always derives from the active workspace (`set_active_workspace`), and the UI never shows or switches system names.

- UI-entered secrets are sealed via `vault.server.ts` (master key in service-role-only `platform_vault`) so any host can decrypt; legacy boxes re-seal on read.
- Page tokens come only from the in-app Facebook flow, encrypted per connection in `channel_credentials`; never a shared env page token.
- Meta (Messenger/WhatsApp) platform secrets are entered in `/admin/meta`, stored AES-GCM encrypted in `meta_settings` (columns not granted to `authenticated`), read server-side via `metaSecret` (DB first, env fallback); the browser only ever gets set/source/last4/date.
- Host moves need no external dashboards: `/admin/meta` captures the admin's current public site as `public_base_url` and re-points Meta webhooks via the Graph API (`syncMetaBaseUrl`); the OAuth callback logs every outcome with a specific reason to `meta_admin_audit` (no secrets) and tolerates repeat hits, because blind "invalid link" errors were undiagnosable.
- Real conversations auto-close `AUTO_CLOSE_MS` post-reply (`closeIdleConversations`, run on webhook hits and order-change triggers); needs_human never closes, and a new inbound reopens the latest conversation instead of creating one.
- WhatsApp rules are pure in `src/core/channels/whatsapp.ts`; host-move steps in `docs/hosting-migration.md`.
- Brand images are repo files in `src/assets/brand` bundled via imports in `src/lib/brand.ts` (favicon stays in `public/`) (never CDN/asset pointers) so they survive host or database moves; uploaded files store bucket paths only, never full URLs.

- Customer identity is pure in `src/core/channels/identity.ts` (WhatsApp: "+phone - profile name", phone stored in `phone`; Messenger: Meta name capped at 3.5 s, else a temporary label) and is auto-healed on each inbound; a failed lookup never blocks ingestion.
- Facebook post comments arrive on the Messenger webhook (`feed`) and are handled by `src/lib/comments.server.ts`: one `facebook_comment_events` row per comment id, page's own comments ignored, public + private replies only when `comment_auto_reply_enabled`; `feed` is subscribed only when the engagement permissions were granted, so messaging never breaks.
<!-- AGENT-MEMORY:BEGIN -->
- Webhooks only verify, store the event row and ACK; processing runs after the response via `afterResponse` (Cloudflare waitUntil, inline fallback). Maintenance is exclusively event-triggered by inbound/outbound changes; never register a Vercel maintenance schedule or restore its removed endpoint, because deployment must not require a paid scheduling plan.
<!-- AGENT-MEMORY:END -->
- The sidebar "last update" line reads the GitHub repo's latest push (repo `pushed_at` vs latest commit, Lovable bots vs external) through the GitHub connector in `repo-update.functions.ts`, polled each minute; the repo is auto-detected (most recently pushed repo of the connected account whose `supabase/config.toml` has this project's backend id, re-detected every few minutes), because pushes can come from Lovable or any external tool and moving the code must need no settings.
- The previous automatic reply architecture (engine2, guidance cards, intent, workflows, test chats, system assistant) was fully removed from UI, code and database; a new one is built from scratch, never by restoring old pieces.
- The architecture runtime (`src/lib/runtime.server.ts`, pure rules in `src/core/runtime`) is shared by sandbox and live; only the side-effect boundary differs (sandbox never sends or writes orders). It runs only the live version (`LIVE_STATUS` = `active`, the value the DB check allows; one per workspace, set by `publishArchitecture` after `auditForPublish`, cleared by `stopArchitecture`). Live replies: see `src/lib/AGENTS.md`.
- Every AI reply passes `verifyClaims` against DB facts before sending; unbacked prices/phones/promises are replaced, because AI alone can't guarantee zero hallucination. Sensitive actions run through `executeOnce` (hashed action key).
- Product pricing in the runtime: C15 AI matches names only (ids validated in code), then pure `src/core/runtime/catalog.ts` decides C03/C09/C08/K11 and only the approved price enters the fact pack, so the AI never sees or invents other prices.
- Runtime purchases use `runtime/order.ts` and durable `runtime_order_drafts`; service-only `save_runtime_order` atomically locks, validates fresh prices and writes order/lines/pointer; sandbox carries state without writes to prevent duplicates and fictional orders.
- Public Supabase browser settings live in `src/integrations/supabase/public-config.ts` and are shared by the client and Vite build defaults; only the URL and publishable key may be bundled, never service-role values.

- Vault rotation is an internal service-only atomic compare-and-swap across encrypted boxes, with a new-key-encrypted retired-key ring and fresh key reads; concurrent requests must not lose access to existing credentials.
- Dafter maintenance runs through existing inbound/outbound event hooks and preserves the durable outbox; unmapped delivery zones send null, never local UUIDs, while explicit mapped zones retain workspace/active checks.
- Dafter order events capture end-of-transaction snapshots via deferred triggers; transport sends a frozen additive signed envelope with stable event identity, using the active installation's authorized account rather than the workspace owner. Never rebuild a historical event from current rows.
- Dafter inbound updates lock the order, validate signed installation identity when supplied, archive stale/equal timestamps without state changes, and deduplicate event identities within the installation; reference seeding is internal-only to prevent cross-workspace writes.
- Dafter mapping and historical backfill writes use service-only RPCs after authenticated owner/admin checks, with SQL rechecking the actor; bounded backfill captures only orders without any prior event so immutable snapshots are never rebuilt.
- Reference evidence updates use scoped, idempotent data migrations that preserve each workspace's original fields verbatim; this keeps audit history without changing integration behavior or conflating internal tests with production readiness.

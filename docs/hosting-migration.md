# Moving Modrator between hosts (Lovable / Vercel / Hostinger)

Meta integrations (Messenger + WhatsApp) live in the backend, not in the UI host.
Moving the UI does NOT require a new Meta app or re-linking customer numbers, as long as the
**stable backend URL, database and secrets stay the same**.

## Stable backend URL
- Saved in `/admin/meta` → "عنوان الخادم الثابت" (`meta_settings.public_base_url`).
- Default: `https://project--<lovable-project-id>.lovable.app` (immutable, survives renames).
- Webhooks and OAuth always use this saved URL — never `window.location.origin`.

| Purpose | Path (append to the stable URL) | Where in Meta |
|---|---|---|
| Messenger webhook | `/api/public/messenger/webhook` | App → Messenger → Webhooks |
| WhatsApp webhook | `/api/public/whatsapp/webhook` | App → WhatsApp → Configuration |
| OAuth redirect | `/api/public/meta/oauth/callback` | Facebook Login for Business → Valid OAuth Redirect URIs |
| Deauthorize | `/api/public/meta/deauthorize` | App settings → Advanced |
| Data deletion | `/api/public/meta/data-deletion` | App settings → Basic |

WhatsApp webhook fields to subscribe: `messages, smb_message_echoes, history, smb_app_state_sync, account_update`.

## Secrets and settings
Stored in the database (encrypted with the master key in `platform_vault`, service-role only), so they travel with the DB:
App ID, App Secret, Messenger Verify Token, WhatsApp Verify Token, Embedded Signup Configuration ID, Graph version,
and every per-workspace page/number token (`channel_credentials`).

Server environment variables the new host needs:
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (required)
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID` (browser)
- `LOVABLE_API_KEY` (AI gateway)
- Optional fallbacks only: `META_APP_SECRET`, `MESSENGER_VERIFY_TOKEN`, `WHATSAPP_VERIFY_TOKEN`
- Optional: `WHATSAPP_REENGAGE_TEMPLATE` = `template_name:lang` (e.g. `follow_up:ar`) — approved template sent instead of free text outside the 24h window.

Nothing is stored in browser storage or local files.

## Scheduled maintenance on Vercel
- `vercel.json` requests `/api/public/cron/workflow-timeouts` every ten minutes (144 runs/day).
- Deploy the complete application, not just its static UI, to Vercel; scheduled calls apply to production deployments only.
- Configure a private `CRON_SECRET` in the production environment. Vercel supplies it as `Authorization: Bearer`; the handler rejects missing/wrong secrets and returns 503 when not configured.
- The Vercel plan must support ten-minute schedules; do not assume Hobby supports this frequency. This file alone does not activate a schedule on Lovable or another host.
- Other hosts need an external scheduler calling the same authenticated endpoint. Never put the secret in a URL or source code.
- Existing event-driven maintenance remains enabled regardless of scheduled deployment.
- Historical-order backfill is explicit and bounded (100 by default, maximum 500). It queues current snapshots only for orders with no previous outbox event; it never reconstructs historical versions or overwrites captured events. Configure product mappings before backfill and confirm before queuing real orders.

## If the stable URL itself must change
1. Deploy the backend at the new URL with the same DB + env.
2. Save the new URL in `/admin/meta` (the page warns which Meta fields to update).
3. Update the 5 URLs above in Meta for Developers (Meta does not update them automatically).
4. Press "اختبار استقبال Webhook" — must succeed before switching traffic.
Customer numbers/pages stay linked; their tokens are not tied to the URL.

## Images and files
- **Brand images (logo, icon, favicon)** are files inside the app code: `src/assets/brand/` (bundled into every
  build, full-size originals in `src/assets/brand/original/`) and `public/favicon.png`. They move with the code
  to any host and do not depend on the database or any CDN.
- **Uploaded files (chat media, guidance photos, payment receipts)** are stored in backend storage buckets.
  The database keeps only the file path (e.g. `workspace/conversation/file.jpg`), never a full link; a
  short-lived link is generated when needed. Changing the UI host needs nothing.
- **If the backend/database itself moves:** copy the `chat-media` bucket (it holds chat media, guidance photos and receipts) to the new
  storage keeping the exact same paths, then the saved records keep working unchanged.
- Product image links typed in the catalog are external addresses owned by the customer and are shown as-is.

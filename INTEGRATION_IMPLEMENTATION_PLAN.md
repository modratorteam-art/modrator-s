# Dafter integration — implementation plan

Counterpart project: `Meza's_One_Dafter` (see its `docs/integration-contract.md`).

## Current state (verified in code)
| Area | Direction | Status |
| --- | --- | --- |
| OAuth 2.0 + PKCE S256 | Dafter is the authorization server; this app is the client (`/oauth/callback/dafter`) | Done; tokens sealed in the vault |
| Orders & customers | This app → Dafter via `dafter_outbox_events`, HMAC-signed, idempotency key, retries, DLQ | Done |
| Event envelope | Frozen signed envelope carries `installation_id` and `occurred_at` (`mapper.ts`, `dafter-sync.server.ts`) | Done |
| Delivery catalog | Dafter is source of truth → `dafter_governorates` / `dafter_delivery_zones` | Done; webhook closed until enabled |
| Order status updates | Dafter → this app, HMAC webhook, `apply_dafter_order_status_update_v2`, stale updates archived | Done |
| Product mapping & backfill | Owner/admin, service-only RPCs | Done |

## Remaining steps
1. Set `DAFTER_DELIVERY_CATALOG_WEBHOOK_ENABLED=true` on the production host once Dafter sends catalog webhooks.
2. Production maintenance schedule: deploy with `CRON_SECRET` set (see `docs/hosting-migration.md`).
3. End-to-end check with a real installation: connect, create order, receive status update, receive zone update.
4. Signed-in UI checks of mapping/backfill screens (needs a real signed-in session).

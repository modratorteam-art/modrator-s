# User-level OAuth: Modrator ↔ Dafter

This implementation keeps two independent OAuth directions: Modrator can act as a client when a signed-in user connects their own Dafter account, and Modrator can act as a provider when an approved external client requests a Modrator user's profile. It does not modify Meta OAuth, messaging channels, workspace data, or conversation/order flows.

## Provider endpoints

- Authorization UI: `/oauth/authorize`
- Token exchange and refresh: `POST /api/public/oauth/token`
- Token revocation: `POST /api/public/oauth/revoke`
- User information: `GET /api/public/oauth/userinfo` with a Bearer access token
- Supported grants: Authorization Code with mandatory PKCE S256, and rotating Refresh Token
- Only `user:profile` is currently allowed. `messages:read` is intentionally not available until a real, separately scoped messages API exists. This is OAuth API authorization, not OpenID Connect; there is no ID token or OIDC issuer/nonce contract.

A platform administrator registers a client at `/admin/oauth-apps`. Redirect URIs must match exactly and use HTTPS, except localhost HTTP during development. Client secrets are salted SHA-256 hashes in the database and are displayed only on creation or explicit rotation. Rotating a secret disables outstanding grants; disabling a client immediately revokes its issued grants.

## Personal Dafter client

A signed-in user starts the connection at `/app/integrations`. Modrator creates a random state, stores only its hash, seals the PKCE verifier with the existing server vault, and returns to `/oauth/callback/dafter`. The callback requires the same authenticated Modrator user that initiated the state. Dafter access and refresh tokens are encrypted with `vaultSeal` before storage in `oauth_connections`; the browser only receives a safe connection summary. Refresh is performed server-side and rotates the encrypted values. Local disconnect wipes the stored ciphertext; a configured Dafter revoke endpoint is called best-effort.

## Workspace delivery-catalog synchronization

The Dafter OAuth client requests `delivery_catalog:read` in addition to its user-profile scope. The initial catalog pull runs automatically when an order needs a delivery zone; the existing integration-panel action remains available as a manual diagnostic. The endpoint is derived automatically from `DAFTER_OUTBOUND_URL` or the known Dafter origin, while `DAFTER_DELIVERY_CATALOG_URL` remains an optional exact-URL override. The application adds `limit=100` and the persisted `offset`, applies each accepted page atomically, and resumes from the last committed offset after a failure. Dafter's `409 governorate_mapping_incomplete` response stops the pull without applying that page.

Existing `shipping_regions` and their explicit mappings are preserved and always take precedence. For an unmapped order, the server resolves an active catalog zone from the frozen customer address: normalized Arabic exact match first, then the nearest known Egyptian governorate, then the deterministic Cairo/default fallback. The selected Dafter UUID is frozen into the event before its first send so retries cannot drift to another zone; a local shipping-region UUID is never sent.

The inbound route is `/api/public/integrations/dafter/delivery-catalog-webhook`. It verifies HMAC-SHA256 over the raw request body and requires an event `installation_id` that matches an active workspace binding, the connected OAuth user's `delivery_catalog:read` scope, and the `idempotency-key` header. The route is open by default and needs no setting; `DAFTER_DELIVERY_CATALOG_WEBHOOK_ENABLED=false` is the only way to close it. The shared secret remains encrypted in the existing Supabase Vault flow and is never emitted to logs.

## Dafter client settings in Supabase Vault

Production settings are stored as named secrets in Supabase Vault. The application reads them through `public.get_dafter_oauth_config()`, a server-only RPC granted to `service_role`; `anon` and `authenticated` cannot execute it. Never add these values to Vite public variables, browser configuration, logs, or Git. Server environment variables with the names below remain supported as a local-development override:

| Vault secret name / environment override                 | Purpose                                                                                             |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `modrator_dafter_client_id` / `DAFTER_CLIENT_ID`         | Dafter OAuth client ID registered for Modrator                                                      |
| `modrator_dafter_client_secret` / `DAFTER_CLIENT_SECRET` | Dafter client secret                                                                                |
| `modrator_dafter_authorize_url` / `DAFTER_AUTHORIZE_URL` | Dafter authorization endpoint (HTTPS)                                                               |
| `modrator_dafter_token_url` / `DAFTER_TOKEN_URL`         | Dafter token endpoint (HTTPS)                                                                       |
| `modrator_dafter_userinfo_url` / `DAFTER_USERINFO_URL`   | Dafter user-info endpoint (HTTPS); response must contain a stable `sub` (or documented stable `id`) |
| `modrator_public_base_url` / `MODRATOR_PUBLIC_BASE_URL`  | Canonical public origin of Modrator; callback path is fixed as `/oauth/callback/dafter`             |
| `modrator_dafter_revoke_url` / `DAFTER_REVOKE_URL`       | Optional revocation endpoint (HTTPS)                                                                |

The token endpoint currently uses `client_secret_post` for compatibility with the supplied implementation. Confirm Dafter's supported client authentication and response contract before production; if it requires HTTP Basic, change the server request builder or use an environment-configurable auth mode before turning the connection on. Also confirm the exact token response fields (`access_token`, optional `refresh_token`, `token_type`, `expires_in`, optional `scope`) and userinfo identity field with Dafter.

## Protocol contract and remaining live tests

Dafter's published OAuth metadata and the endpoints recorded for this integration were checked before registration. The implementation currently sends `client_secret_post`; the production account connection still needs a real Authorization Code + PKCE S256 exchange to verify Dafter's token response fields, refresh behavior, userinfo identity field and revocation behavior. Until that end-to-end test succeeds with a dedicated test account, do not describe a live user-account connection as verified.

## Storage and transaction safety

OAuth client tables have RLS enabled and direct browser roles have no table grants. User-specific reads/writes pass through authenticated server functions and are scoped by the verified `user_id`. Authorization codes and issued token values are stored as SHA-256 hashes only. SQL functions consume codes and issue token hashes atomically, rotate refresh tokens atomically, and revoke the token family when a previously rotated refresh token is reused. `oauth_refresh_token_history` stores only hashes and is service-role-only.

## Automatic webhook secret re-sync

Inbound Dafter webhooks (order status and delivery catalog) always require a valid
`x-modrator-signature`. When the stored secret does not verify the request, Modrator calls
`GET {Dafter origin}/api/public/integrations/modrator/webhook-secret` with the installation's
OAuth bearer token and `x-dafter-installation-id`, expects `{ "secret": "<32–512 printable chars>" }`,
re-checks the same request with it and stores it sealed. The installation id alone never
authenticates a request. Until Dafter serves that endpoint, mismatched requests keep getting 401.

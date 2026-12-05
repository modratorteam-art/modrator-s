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

## Required server environment

Set these only in the server runtime, never in Vite public variables or client-side configuration:

| Variable | Purpose |
| --- | --- |
| `DAFTER_CLIENT_ID` | Dafter OAuth client ID registered for Modrator |
| `DAFTER_CLIENT_SECRET` | Dafter client secret |
| `DAFTER_AUTHORIZE_URL` | Dafter authorization endpoint (HTTPS) |
| `DAFTER_TOKEN_URL` | Dafter token endpoint (HTTPS) |
| `DAFTER_USERINFO_URL` | Dafter user-info endpoint (HTTPS); response must contain a stable `sub` (or documented stable `id`) |
| `MODRATOR_PUBLIC_BASE_URL` | Canonical public origin of Modrator, for example `https://<production-host>`; callback path is fixed as `/oauth/callback/dafter` |
| `DAFTER_REVOKE_URL` | Optional revocation endpoint (HTTPS) |

The token endpoint currently uses `client_secret_post` for compatibility with the supplied implementation. Confirm Dafter's supported client authentication and response contract before production; if it requires HTTP Basic, change the server request builder or use an environment-configurable auth mode before turning the connection on. Also confirm the exact token response fields (`access_token`, optional `refresh_token`, `token_type`, `expires_in`, optional `scope`) and userinfo identity field with Dafter.

## Protocol assumptions requiring Dafter confirmation

No Dafter integration credentials or authoritative OAuth specification were available during implementation. The host names and paths mentioned in the original plan (for example `dafter.app/oauth/authorize` and `/oauth/token`) were not live-verified. Before production, obtain Dafter's official endpoint URLs and confirm Authorization Code + PKCE S256, redirect URI registration, token client-auth method, refresh/revoke behavior, userinfo schema and the meaning/stability of `sub`. Until then, the Modrator provider flow and tests are implemented, but a live Dafter account connection is not verified.

## Storage and transaction safety

OAuth client tables have RLS enabled and direct browser roles have no table grants. User-specific reads/writes pass through authenticated server functions and are scoped by the verified `user_id`. Authorization codes and issued token values are stored as SHA-256 hashes only. SQL functions consume codes and issue token hashes atomically, rotate refresh tokens atomically, and revoke the token family when a previously rotated refresh token is reused. `oauth_refresh_token_history` stores only hashes and is service-role-only.

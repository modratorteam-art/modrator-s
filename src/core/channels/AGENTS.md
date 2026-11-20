# Channels rules

- Messenger handover conflicts (Meta 2018300) are only classified, never auto-resolved: `isMetaHandoverLockError` in `src/core/channels/meta.ts` reads the preserved original error (no extra column, so no migration on the external DB); the alert derives from recent unresolved failed deliveries of the workspace's own page via `handoverStatus`. No thread takeover, control requests or extra retries.

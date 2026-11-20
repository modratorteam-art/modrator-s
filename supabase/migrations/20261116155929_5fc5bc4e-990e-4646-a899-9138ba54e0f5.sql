REVOKE EXECUTE ON FUNCTION public.lease_caller_allowed(uuid) FROM authenticated, anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.acquire_conversation_lease(uuid, text, int) FROM authenticated, anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.renew_conversation_lease(uuid, text, bigint, int) FROM authenticated, anon, PUBLIC;
REVOKE EXECUTE ON FUNCTION public.release_conversation_lease(uuid, text, bigint) FROM authenticated, anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.lease_caller_allowed(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.acquire_conversation_lease(uuid, text, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.renew_conversation_lease(uuid, text, bigint, int) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_conversation_lease(uuid, text, bigint) TO service_role;
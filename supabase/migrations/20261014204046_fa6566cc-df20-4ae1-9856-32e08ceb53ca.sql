ALTER FUNCTION public.ai_sell_rate(numeric, numeric, numeric) SET search_path = public;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role), public.is_platform_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.trg_workspace_ai_account(), public.audit_billing_row() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.active_cash_numbers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role), public.is_platform_admin(), public.active_cash_numbers() TO authenticated, service_role;
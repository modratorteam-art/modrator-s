-- Read the Dafter OAuth client configuration only from trusted server code.
-- Secret values live in Supabase Vault and are never exposed to anon/authenticated roles.
create or replace function public.get_dafter_oauth_config()
returns table (
  client_id text,
  client_secret text,
  authorize_url text,
  token_url text,
  userinfo_url text,
  revoke_url text,
  public_base_url text
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    max(decrypted_secret) filter (where name = 'modrator_dafter_client_id'),
    max(decrypted_secret) filter (where name = 'modrator_dafter_client_secret'),
    max(decrypted_secret) filter (where name = 'modrator_dafter_authorize_url'),
    max(decrypted_secret) filter (where name = 'modrator_dafter_token_url'),
    max(decrypted_secret) filter (where name = 'modrator_dafter_userinfo_url'),
    max(decrypted_secret) filter (where name = 'modrator_dafter_revoke_url'),
    max(decrypted_secret) filter (where name = 'modrator_public_base_url')
  from vault.decrypted_secrets
  where name = any (array[
    'modrator_dafter_client_id',
    'modrator_dafter_client_secret',
    'modrator_dafter_authorize_url',
    'modrator_dafter_token_url',
    'modrator_dafter_userinfo_url',
    'modrator_dafter_revoke_url',
    'modrator_public_base_url'
  ]::text[]);
$function$;

revoke all on function public.get_dafter_oauth_config() from public;
revoke all on function public.get_dafter_oauth_config() from anon, authenticated;
grant execute on function public.get_dafter_oauth_config() to service_role;

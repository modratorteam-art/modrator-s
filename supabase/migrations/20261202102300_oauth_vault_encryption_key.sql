-- Server-only lifecycle helpers for the OAuth encryption key.
-- The secret is generated only by an explicit admin action; application startup never creates it.

create or replace function public.oauth_encryption_key_ready()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from vault.secrets s
    where s.name = 'modrator_oauth_token_encryption_key'
  );
$$;

create or replace function public.oauth_get_encryption_key()
returns text
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select ds.decrypted_secret
  from vault.decrypted_secrets ds
  where ds.name = 'modrator_oauth_token_encryption_key'
  limit 1;
$$;

create or replace function public.oauth_ensure_encryption_key()
returns boolean
language plpgsql
volatile
security definer
set search_path = pg_catalog
as $$
declare
  generated_key text;
begin
  perform pg_catalog.pg_advisory_xact_lock(1919550952, 1213423945);

  if exists (
    select 1
    from vault.secrets s
    where s.name = 'modrator_oauth_token_encryption_key'
  ) then
    return false;
  end if;

  generated_key := pg_catalog.encode(extensions.gen_random_bytes(48), 'base64');
  perform vault.create_secret(
    generated_key,
    'modrator_oauth_token_encryption_key',
    'Modrator OAuth client-secret and token encryption key',
    null::uuid
  );
  return true;
end;
$$;

revoke all on function public.oauth_encryption_key_ready() from public, anon, authenticated;
revoke all on function public.oauth_get_encryption_key() from public, anon, authenticated;
revoke all on function public.oauth_ensure_encryption_key() from public, anon, authenticated;
grant execute on function public.oauth_encryption_key_ready() to service_role;
grant execute on function public.oauth_get_encryption_key() to service_role;
grant execute on function public.oauth_ensure_encryption_key() to service_role;

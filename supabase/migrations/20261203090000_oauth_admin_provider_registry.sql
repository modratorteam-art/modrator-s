-- OAuth partner registry
-- Public partner configuration is administrative and must not live in a user-owned connection.
-- This migration is intentionally not applied remotely until the target Supabase project is confirmed.

create table if not exists public.oauth_partner_providers (
  id uuid primary key default gen_random_uuid(),
  app_id text not null unique check (app_id ~ '^[a-z][a-z0-9_-]{1,63}$'),
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '',
  icon_url text,
  is_active boolean not null default false,
  outbound_enabled boolean not null default false,
  inbound_enabled boolean not null default false,
  base_url text,
  metadata_url text,
  authorization_url text,
  token_url text,
  revocation_url text,
  outbound_client_id text,
  token_endpoint_auth_method text not null default 'client_secret_post'
    check (token_endpoint_auth_method in ('client_secret_basic', 'client_secret_post', 'none')),
  allowed_scopes text[] not null default '{}',
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    not is_active
    or (
      (not outbound_enabled or (
        authorization_url is not null and token_url is not null and outbound_client_id is not null
        and cardinality(allowed_scopes) > 0
      ))
      and (outbound_enabled or inbound_enabled)
    )
  )
);

create table if not exists public.oauth_partner_provider_secrets (
  provider_id uuid primary key references public.oauth_partner_providers(id) on delete cascade,
  client_secret_ciphertext text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists oauth_partner_providers_active_idx
  on public.oauth_partner_providers (is_active, outbound_enabled, inbound_enabled);

alter table public.oauth_partner_providers enable row level security;
alter table public.oauth_partner_provider_secrets enable row level security;

-- No browser role may read or write registry rows. Admin server functions use service_role.
drop policy if exists oauth_partner_providers_deny_anon on public.oauth_partner_providers;
create policy oauth_partner_providers_deny_anon
  on public.oauth_partner_providers for all to anon using (false) with check (false);
drop policy if exists oauth_partner_providers_deny_authenticated on public.oauth_partner_providers;
create policy oauth_partner_providers_deny_authenticated
  on public.oauth_partner_providers for all to authenticated using (false) with check (false);
drop policy if exists oauth_partner_provider_secrets_deny_anon on public.oauth_partner_provider_secrets;
create policy oauth_partner_provider_secrets_deny_anon
  on public.oauth_partner_provider_secrets for all to anon using (false) with check (false);
drop policy if exists oauth_partner_provider_secrets_deny_authenticated on public.oauth_partner_provider_secrets;
create policy oauth_partner_provider_secrets_deny_authenticated
  on public.oauth_partner_provider_secrets for all to authenticated using (false) with check (false);

create or replace function public.touch_oauth_partner_provider_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists oauth_partner_providers_touch_updated_at on public.oauth_partner_providers;
create trigger oauth_partner_providers_touch_updated_at
before update on public.oauth_partner_providers
for each row execute function public.touch_oauth_partner_provider_updated_at();

drop trigger if exists oauth_partner_provider_secrets_touch_updated_at on public.oauth_partner_provider_secrets;
create trigger oauth_partner_provider_secrets_touch_updated_at
before update on public.oauth_partner_provider_secrets
for each row execute function public.touch_oauth_partner_provider_updated_at();

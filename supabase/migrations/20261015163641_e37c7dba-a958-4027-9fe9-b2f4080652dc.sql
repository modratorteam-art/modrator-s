create table if not exists public.platform_vault (
  id int primary key default 1 check (id = 1),
  master_key text not null,
  created_at timestamptz not null default now()
);
alter table public.platform_vault enable row level security;
revoke all on public.platform_vault from anon, authenticated;
grant select, insert on public.platform_vault to service_role;
insert into public.platform_vault (id, master_key)
values (1, replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''))
on conflict (id) do nothing;
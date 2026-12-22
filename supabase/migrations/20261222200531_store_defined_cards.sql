begin;

create table if not exists public.store_defined_cards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  card_id text not null check (card_id in (
    'card_greeting',
    'card_product_inquiry',
    'card_purchase_intent',
    'card_order_creation',
    'card_order_tracking',
    'card_complaints',
    'card_shipping_policy',
    'card_warranty_policy',
    'card_general_topics',
    'card_customer_reception',
    'card_response_voice',
    'card_offers_discounts'
  )),
  instructions text not null default '',
  examples jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_defined_cards_workspace_card_unique unique (workspace_id, card_id)
);

create index if not exists store_defined_cards_workspace_idx on public.store_defined_cards(workspace_id);

alter table public.store_defined_cards enable row level security;

create policy store_defined_cards_select on public.store_defined_cards
  for select to authenticated
  using (public.is_workspace_member(workspace_id, auth.uid()));

create policy store_defined_cards_insert on public.store_defined_cards
  for insert to authenticated
  with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));

create policy store_defined_cards_update on public.store_defined_cards
  for update to authenticated
  using (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]))
  with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));

grant select, insert, update, delete on public.store_defined_cards to authenticated;
grant all on public.store_defined_cards to service_role;

commit;

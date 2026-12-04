begin;

create table public.guidance_prompts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_text text not null check (char_length(btrim(source_text)) between 1 and 20000),
  status text not null default 'completed' check (status in ('processing','completed','failed')),
  error_message text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.guidance_cards (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  prompt_id uuid references public.guidance_prompts(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  card_type text not null check (card_type in ('conditional_fact','behavior_rule','routing_override')),
  scope text not null check (scope in ('global','product','shipping','objection')),
  activation jsonb not null default '{}'::jsonb check (jsonb_typeof(activation) = 'object'),
  content text not null check (char_length(btrim(content)) between 1 and 10000),
  active boolean not null default true,
  priority integer not null default 50 check (priority between 0 and 1000),
  product_id uuid references public.catalog_items(id) on delete set null,
  section text,
  source_reference text,
  target_capability text not null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint guidance_cards_product_scope_check check (scope <> 'product' or product_id is not null),
  constraint guidance_cards_target_check check (char_length(btrim(target_capability)) between 1 and 120)
);

create index guidance_prompts_workspace_created_idx on public.guidance_prompts(workspace_id, created_at desc);
create index guidance_cards_workspace_active_scope_idx on public.guidance_cards(workspace_id, active, scope, priority desc);
create index guidance_cards_workspace_product_idx on public.guidance_cards(workspace_id, product_id) where product_id is not null;
create index guidance_cards_prompt_idx on public.guidance_cards(prompt_id);

create trigger guidance_cards_updated before update on public.guidance_cards for each row execute function public.update_updated_at_column();

alter table public.guidance_prompts enable row level security;
alter table public.guidance_cards enable row level security;
grant select, insert, update, delete on public.guidance_prompts to authenticated;
grant select, insert, update, delete on public.guidance_cards to authenticated;
grant all on public.guidance_prompts, public.guidance_cards to service_role;

create policy guidance_prompts_read on public.guidance_prompts for select to authenticated using (public.is_workspace_member(workspace_id, auth.uid()));
create policy guidance_prompts_insert on public.guidance_prompts for insert to authenticated with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));
create policy guidance_prompts_update on public.guidance_prompts for update to authenticated using (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[])) with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));
create policy guidance_prompts_delete on public.guidance_prompts for delete to authenticated using (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));

create policy guidance_cards_read on public.guidance_cards for select to authenticated using (public.is_workspace_member(workspace_id, auth.uid()));
create policy guidance_cards_insert on public.guidance_cards for insert to authenticated with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));
create policy guidance_cards_update on public.guidance_cards for update to authenticated using (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[])) with check (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));
create policy guidance_cards_delete on public.guidance_cards for delete to authenticated using (public.has_workspace_role(workspace_id, auth.uid(), array['owner','admin']::public.workspace_role[]));

commit;

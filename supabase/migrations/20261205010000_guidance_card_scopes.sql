begin;

alter table public.guidance_cards
  drop constraint if exists guidance_cards_scope_check;

alter table public.guidance_cards
  add constraint guidance_cards_scope_check
  check (scope in ('global', 'product', 'shipping', 'purchase', 'order_manage', 'objection', 'clarification'));

commit;

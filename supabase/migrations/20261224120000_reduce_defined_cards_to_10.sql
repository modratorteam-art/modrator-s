begin;

delete from public.store_defined_cards
where card_id in ('card_greeting', 'card_general_topics');

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = any (c.conkey)
    where c.conrelid = 'public.store_defined_cards'::regclass
      and c.contype = 'c'
      and a.attname = 'card_id'
  loop
    execute format('alter table public.store_defined_cards drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.store_defined_cards
  add constraint store_defined_cards_card_id_check check (card_id in (
    'card_product_inquiry',
    'card_purchase_intent',
    'card_order_creation',
    'card_order_tracking',
    'card_complaints',
    'card_shipping_policy',
    'card_warranty_policy',
    'card_customer_reception',
    'card_response_voice',
    'card_offers_discounts'
  ));

commit;

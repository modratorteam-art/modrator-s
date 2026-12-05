begin;

create index if not exists idx_conversations_open_idle
  on public.conversations (last_message_at)
  where status = 'open';

create or replace function public.close_idle_conversations()
returns integer
language sql
volatile
set search_path = pg_catalog, public
as $function$
  with eligible as (
    select c.id
    from public.conversations as c
    where c.status = 'open'::public.conversation_status
      and c.last_message_at <= now() - interval '15 minutes'
      and (
        select m.direction
        from public.messages as m
        where m.conversation_id = c.id
        order by m.created_at desc
        limit 1
      ) = 'outbound'::public.message_direction
    order by c.last_message_at asc, c.id asc
    limit 100
    for update of c skip locked
  ), closed as (
    update public.conversations as c
    set status = 'closed'::public.conversation_status
    from eligible as e
    where c.id = e.id
      and c.status = 'open'::public.conversation_status
      and c.last_message_at <= now() - interval '15 minutes'
    returning c.id
  )
  select count(*)::integer from closed;
$function$;

revoke all on function public.close_idle_conversations() from public;
revoke all on function public.close_idle_conversations() from anon, authenticated;
grant execute on function public.close_idle_conversations() to service_role;

commit;

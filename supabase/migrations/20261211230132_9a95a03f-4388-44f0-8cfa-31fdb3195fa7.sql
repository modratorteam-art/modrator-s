create or replace function public.set_dafter_oauth_credentials(p_client_id text, p_client_secret text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if coalesce(length(p_client_id),0) not between 1 and 200 or coalesce(length(p_client_secret),0) not between 16 and 2048 then
    raise exception 'invalid credentials';
  end if;
  select id into v_id from vault.secrets where name = 'modrator_dafter_client_id';
  if v_id is null then perform vault.create_secret(p_client_id, 'modrator_dafter_client_id');
  else perform vault.update_secret(v_id, p_client_id); end if;
  v_id := null;
  select id into v_id from vault.secrets where name = 'modrator_dafter_client_secret';
  if v_id is null then perform vault.create_secret(p_client_secret, 'modrator_dafter_client_secret');
  else perform vault.update_secret(v_id, p_client_secret); end if;
end;
$$;
revoke all on function public.set_dafter_oauth_credentials(text, text) from public, anon, authenticated;
grant execute on function public.set_dafter_oauth_credentials(text, text) to service_role;
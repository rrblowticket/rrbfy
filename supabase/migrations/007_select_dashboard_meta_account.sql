-- Mantém uma única conta Meta selecionada por dashboard.
create or replace function public.select_dashboard_meta_account(
  p_dashboard_id uuid,
  p_account_id uuid
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- Serializa alterações simultâneas da seleção no mesmo dashboard.
  perform 1
  from public.dashboards
  where id = p_dashboard_id and user_id = auth.uid()
  for update;

  if not found then
    return false;
  end if;

  perform 1
  from public.ad_accounts
  where id = p_account_id
    and dashboard_id = p_dashboard_id
    and user_id = auth.uid()
    and platform = 'meta'
  for update;

  if not found then
    return false;
  end if;

  update public.ad_accounts
  set selected = (id = p_account_id)
  where dashboard_id = p_dashboard_id
    and user_id = auth.uid()
    and platform = 'meta'
    and selected is distinct from (id = p_account_id);

  return true;
end;
$$;

revoke execute on function public.select_dashboard_meta_account(uuid, uuid) from public;
grant execute on function public.select_dashboard_meta_account(uuid, uuid) to authenticated;

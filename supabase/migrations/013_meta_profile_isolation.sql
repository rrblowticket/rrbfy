-- Preserve existing rows and selected accounts. Legacy identities are grouped by
-- exact existing credential, never by name. Their Meta ID is verified on refresh.
alter table public.ad_accounts add column if not exists profile_connection_id uuid,
  add column if not exists meta_profile_id text;
with groups as (
  select user_id,dashboard_id,access_token,gen_random_uuid() as connection_id
  from public.ad_accounts where platform='meta' and dashboard_id is not null
  and nullif(access_token,'') is not null and profile_connection_id is null
  group by user_id,dashboard_id,access_token
)
update public.ad_accounts a set profile_connection_id=g.connection_id
from groups g where a.user_id=g.user_id and a.dashboard_id=g.dashboard_id
and a.access_token=g.access_token and a.platform='meta' and a.profile_connection_id is null;

drop index if exists public.idx_ad_accounts_dashboard_unique;
create unique index if not exists idx_ad_accounts_dashboard_profile_unique
on public.ad_accounts(user_id,dashboard_id,platform,account_id,profile_connection_id);
create unique index if not exists idx_ad_accounts_dashboard_legacy_unique
on public.ad_accounts(user_id,coalesce(dashboard_id,'00000000-0000-0000-0000-000000000000'::uuid),platform,account_id)
where profile_connection_id is null;

create table if not exists public.meta_oauth_states (
  state_hash text primary key, user_id uuid not null, dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  redirect_uri text not null, expires_at timestamptz not null
);
alter table public.meta_oauth_states enable row level security;
revoke all on public.meta_oauth_states from public,anon,authenticated;
grant select,insert,delete on public.meta_oauth_states to service_role;

-- Only service role can import a verified Meta identity; serialize per dashboard.
create or replace function public.save_verified_meta_connection(
  p_user uuid,p_dashboard uuid,p_profile text,p_name text,p_token text,
  p_expires timestamptz,p_accounts jsonb,p_connection uuid default null
) returns integer language plpgsql security invoker set search_path = '' as $$
declare conn uuid; count_saved integer;
begin
  perform 1 from public.dashboards where id=p_dashboard and user_id=p_user for update;
  if not found or nullif(p_profile,'') is null or nullif(p_token,'') is null then
    raise exception 'Invalid dashboard or Meta identity';
  end if;
  if p_connection is not null then
    select profile_connection_id into conn from public.ad_accounts
      where user_id=p_user and dashboard_id=p_dashboard and platform='meta'
      and profile_connection_id=p_connection and (meta_profile_id=p_profile or (meta_profile_id is null and access_token=p_token)) limit 1;
    if conn is null then raise exception 'Profile mismatch'; end if;
  else
    select profile_connection_id into conn from public.ad_accounts
      where user_id=p_user and dashboard_id=p_dashboard and platform='meta'
      and profile_connection_id is not null and (meta_profile_id=p_profile or (meta_profile_id is null and access_token=p_token))
      order by (meta_profile_id=p_profile) desc nulls last, selected desc limit 1;
    conn:=coalesce(conn,gen_random_uuid());
  end if;
  update public.ad_accounts set meta_profile_id=p_profile,profile_name=p_name,
    access_token=p_token,token_expires_at=coalesce(p_expires,token_expires_at)
  where user_id=p_user and dashboard_id=p_dashboard and platform='meta' and profile_connection_id=conn;
  insert into public.ad_accounts(user_id,dashboard_id,platform,account_id,name,status,profile_name,
    access_token,token_expires_at,business_id,business_name,profile_connection_id,meta_profile_id,selected)
  select p_user,p_dashboard,'meta',x.account_id,x.name,x.status,p_name,p_token,p_expires,
    x.business_id,x.business_name,conn,p_profile,false
  from jsonb_to_recordset(p_accounts) as x(account_id text,name text,status text,business_id text,business_name text)
  on conflict(user_id,dashboard_id,platform,account_id,profile_connection_id) do update
    set name=excluded.name,status=excluded.status,business_id=excluded.business_id,business_name=excluded.business_name;
  get diagnostics count_saved = row_count;
  return count_saved;
end $$;
revoke all on function public.save_verified_meta_connection(uuid,uuid,text,text,text,timestamptz,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.save_verified_meta_connection(uuid,uuid,text,text,text,timestamptz,jsonb,uuid) to service_role;

alter table public.taxes_expenses add column if not exists dashboard_id uuid references public.dashboards(id);
-- A dashboard cannot contain rows owned by another RRBFY user.
create unique index if not exists idx_dashboards_id_owner on public.dashboards(id,user_id);
alter table public.ad_accounts add constraint ad_accounts_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;
alter table public.webhooks_config add constraint webhooks_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;
alter table public.pixels_config add constraint pixels_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;
alter table public.sales_orders add constraint sales_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;
alter table public.taxes_expenses add constraint taxes_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;
alter table public.meta_oauth_states add constraint oauth_state_dashboard_owner_fk foreign key(dashboard_id,user_id) references public.dashboards(id,user_id) on delete cascade;

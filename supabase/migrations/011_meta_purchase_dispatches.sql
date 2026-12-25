-- Persistent per-pixel Purchase dispatch gate. No customer information or access tokens.
create table public.meta_purchase_dispatches (
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null,
  external_order_id text not null,
  pixel_id text not null,
  dashboard_id uuid references public.dashboards(id) on delete set null,
  status text not null check (status in ('claimed','sent','rejected','uncertain','legacy_unverified')),
  test_mode boolean not null default false,
  http_status integer,
  events_received integer,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (user_id, platform, external_order_id, pixel_id),
  check ((pixel_id = '__legacy__') = (status = 'legacy_unverified'))
);
alter table public.meta_purchase_dispatches enable row level security;
revoke all on public.meta_purchase_dispatches from public, anon, authenticated;
grant select, insert, update on public.meta_purchase_dispatches to service_role;
create index meta_purchase_dispatches_dashboard_id_idx on public.meta_purchase_dispatches(dashboard_id);
-- Older approved/refunded/chargeback orders had no dispatch ledger. Do not silently replay them.
insert into public.meta_purchase_dispatches(user_id,platform,external_order_id,pixel_id,dashboard_id,status)
select user_id,platform,external_order_id,'__legacy__',dashboard_id,'legacy_unverified'
from public.sales_orders
where status in ('approved','refunded','chargeback')
on conflict do nothing;

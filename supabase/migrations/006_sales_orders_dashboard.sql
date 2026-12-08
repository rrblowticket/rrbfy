-- Migração 006: Isolar pedidos e eventos de webhook por dashboard
-- Execute no SQL Editor do Supabase.

alter table public.sales_orders
  add column if not exists dashboard_id uuid references public.dashboards(id) on delete set null;

create index if not exists idx_sales_orders_dashboard
  on public.sales_orders(user_id, dashboard_id, created_at desc);

alter table public.webhook_events
  add column if not exists dashboard_id uuid references public.dashboards(id) on delete set null;

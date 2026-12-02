-- rrbfy — Schema completo do banco de dados (Supabase / PostgreSQL)
-- Execute no SQL Editor do Supabase (Database -> SQL Editor -> New Query).

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. dashboards
-- ============================================================================
create table if not exists public.dashboards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_dashboards_user_id on public.dashboards(user_id);

alter table public.dashboards enable row level security;

create policy "dashboards_select_own" on public.dashboards
  for select using (auth.uid() = user_id);
create policy "dashboards_insert_own" on public.dashboards
  for insert with check (auth.uid() = user_id);
create policy "dashboards_update_own" on public.dashboards
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "dashboards_delete_own" on public.dashboards
  for delete using (auth.uid() = user_id);

-- ============================================================================
-- 2. ad_accounts
-- ============================================================================
create table if not exists public.ad_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('meta', 'google', 'kwai', 'tiktok', 'taboola')),
  account_id text not null,
  name text not null,
  access_token text,
  status text not null default 'active' check (status in ('active', 'paused', 'disconnected', 'error')),
  last_sync_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, platform, account_id)
);

create index if not exists idx_ad_accounts_user_id on public.ad_accounts(user_id);

alter table public.ad_accounts enable row level security;

create policy "ad_accounts_select_own" on public.ad_accounts
  for select using (auth.uid() = user_id);
create policy "ad_accounts_insert_own" on public.ad_accounts
  for insert with check (auth.uid() = user_id);
create policy "ad_accounts_update_own" on public.ad_accounts
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ad_accounts_delete_own" on public.ad_accounts
  for delete using (auth.uid() = user_id);

-- ============================================================================
-- 3. meta_metrics
-- ============================================================================
create table if not exists public.meta_metrics (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references public.ad_accounts(id) on delete cascade,
  date date not null,
  hour smallint not null default 0 check (hour >= 0 and hour <= 23),
  campaign_id text not null,
  campaign_name text not null,
  adset_id text,
  adset_name text,
  ad_id text,
  ad_name text,
  status text not null default 'ACTIVE',
  budget numeric(14, 2) not null default 0,
  spend numeric(14, 2) not null default 0,
  impressions integer not null default 0,
  reach integer not null default 0,
  link_clicks integer not null default 0,
  landing_page_views integer not null default 0,
  cpm numeric(10, 4) not null default 0,
  ctr numeric(10, 4) not null default 0,
  cpc numeric(10, 4) not null default 0,
  add_to_cart integer not null default 0,
  initiate_checkout integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_meta_metrics_account_date
  on public.meta_metrics(ad_account_id, date, hour);
create index if not exists idx_meta_metrics_campaign
  on public.meta_metrics(campaign_id);

alter table public.meta_metrics enable row level security;

create policy "meta_metrics_select_own" on public.meta_metrics
  for select using (
    exists (
      select 1 from public.ad_accounts a
      where a.id = meta_metrics.ad_account_id and a.user_id = auth.uid()
    )
  );
create policy "meta_metrics_insert_own" on public.meta_metrics
  for insert with check (
    exists (
      select 1 from public.ad_accounts a
      where a.id = meta_metrics.ad_account_id and a.user_id = auth.uid()
    )
  );
create policy "meta_metrics_update_own" on public.meta_metrics
  for update using (
    exists (
      select 1 from public.ad_accounts a
      where a.id = meta_metrics.ad_account_id and a.user_id = auth.uid()
    )
  );
create policy "meta_metrics_delete_own" on public.meta_metrics
  for delete using (
    exists (
      select 1 from public.ad_accounts a
      where a.id = meta_metrics.ad_account_id and a.user_id = auth.uid()
    )
  );

-- ============================================================================
-- 4. webhooks_config (Hotmart, Kiwify, Kirvano, Cakto, Mercado Pago)
-- ============================================================================
create table if not exists public.webhooks_config (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('hotmart', 'kiwify', 'kirvano', 'cakto', 'mercadopago')),
  name text not null,
  secret_token text not null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now()
);

create index if not exists idx_webhooks_config_user_id on public.webhooks_config(user_id);

alter table public.webhooks_config enable row level security;

create policy "webhooks_config_own" on public.webhooks_config
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 5. pixels_config
-- ============================================================================
create table if not exists public.pixels_config (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  pixel_id text not null,
  platform text not null check (platform in ('meta', 'google', 'kwai', 'tiktok', 'taboola')),
  product_name text,
  access_token text,
  test_event_code text,
  status text not null default 'active' check (status in ('active', 'inactive')),
  created_at timestamptz not null default now()
);

create index if not exists idx_pixels_config_user_id on public.pixels_config(user_id);

alter table public.pixels_config enable row level security;

create policy "pixels_config_own" on public.pixels_config
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 6. sales_orders
-- ============================================================================
create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('hotmart', 'kiwify', 'kirvano', 'cakto', 'mercadopago', 'manual')),
  external_order_id text not null,
  product_name text not null,
  status text not null check (status in ('approved', 'pending', 'refunded', 'chargeback', 'refused')),
  payment_method text not null check (payment_method in ('pix', 'credit_card', 'debit_card', 'boleto', 'other')),
  gross_amount numeric(14, 2) not null default 0,
  net_amount numeric(14, 2) not null default 0,
  utm_source text,
  utm_campaign text,
  utm_medium text,
  utm_content text,
  utm_term text,
  xcod text,
  sck text,
  created_at timestamptz not null default now(),
  unique (user_id, platform, external_order_id)
);

create index if not exists idx_sales_orders_user_created
  on public.sales_orders(user_id, created_at desc);
create index if not exists idx_sales_orders_status
  on public.sales_orders(user_id, status);
create index if not exists idx_sales_orders_utm_campaign
  on public.sales_orders(user_id, utm_campaign);

alter table public.sales_orders enable row level security;

create policy "sales_orders_own" on public.sales_orders
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 7. taxes_expenses
-- ============================================================================
create table if not exists public.taxes_expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  type text not null check (type in ('sales_tax', 'meta_tax', 'gateway_fee', 'product_cost', 'additional_expense')),
  name text not null,
  value_type text not null check (value_type in ('percentage', 'fixed')),
  value numeric(14, 4) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_taxes_expenses_user_id on public.taxes_expenses(user_id);

alter table public.taxes_expenses enable row level security;

create policy "taxes_expenses_own" on public.taxes_expenses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 8. tracking_tests
-- ============================================================================
create table if not exists public.tracking_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  traffic_source text not null,
  platform text not null,
  test_url text not null,
  status text not null default 'pending' check (status in ('pending', 'passed', 'failed')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_tracking_tests_user_id on public.tracking_tests(user_id, created_at desc);

alter table public.tracking_tests enable row level security;

create policy "tracking_tests_own" on public.tracking_tests
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);


-- ============================================================================
-- 9. webhook_events (Log de eventos recebidos)
-- ============================================================================
create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null,
  event_type text not null,
  status text not null check (status in ('processed', 'failed', 'ignored')),
  error_message text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_webhook_events_user_created
  on public.webhook_events(user_id, created_at desc);

alter table public.webhook_events enable row level security;

create policy "webhook_events_own" on public.webhook_events
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

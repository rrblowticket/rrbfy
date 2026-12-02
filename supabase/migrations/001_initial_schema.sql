-- rrbfy — Schema inicial (Etapa 1 + preparação Etapa 2)
-- Execute no SQL Editor do Supabase ou via `supabase db push`.

create extension if not exists "pgcrypto";

-- 1. Dashboards (sem limite por usuário)
create table if not exists public.dashboards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.dashboards enable row level security;

create policy "dashboards_own"
  on public.dashboards
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 2. Conexões com plataformas de anúncios (tokens apenas no servidor na Etapa 2)
create table if not exists public.platform_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('meta', 'google', 'kwai', 'tiktok', 'taboola')),
  account_label text,
  external_user_id text,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.platform_connections enable row level security;

create policy "platform_connections_own"
  on public.platform_connections
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 3. Contas de anúncio vinculadas a dashboards (sem limite)
create table if not exists public.ad_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  connection_id uuid references public.platform_connections(id) on delete set null,
  platform text not null check (platform in ('meta', 'google', 'kwai', 'tiktok', 'taboola')),
  external_id text not null,
  name text not null,
  currency text not null default 'BRL',
  timezone text not null default 'America/Sao_Paulo',
  status text not null default 'active',
  created_at timestamptz not null default now(),
  unique (dashboard_id, platform, external_id)
);

alter table public.ad_accounts enable row level security;

create policy "ad_accounts_own"
  on public.ad_accounts
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Pedidos / vendas atribuídas via webhook
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  external_id text not null,
  source text not null,
  status text not null check (status in ('approved', 'pending', 'refunded', 'chargeback')),
  payment_method text,
  gross_amount numeric(14, 2) not null default 0,
  net_amount numeric(14, 2) not null default 0,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  utm_term text,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, source, external_id)
);

alter table public.orders enable row level security;

create policy "orders_own"
  on public.orders
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

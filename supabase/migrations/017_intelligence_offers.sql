-- =============================================================================
-- Migration 017 (branch feat/rrbfy-intelligence):
-- Etapa 01 — Inteligência de Campanhas (configuração financeira e linha de base
-- personalizada por oferta).
--
-- ADITIVA E REVERSÍVEL: não altera tabelas existentes, não modifica o motor de
-- rastreamento, pixels, CAPI, UTMs, webhooks ou campanhas Meta.
-- Não aplicar automaticamente em produção.
-- =============================================================================

create table if not exists public.intelligence_offers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  offer_name text not null,
  linked_product_name text,
  sales_platform text not null default 'hotmart',
  ad_account_id uuid references public.ad_accounts(id) on delete set null,
  currency text not null default 'BRL' check (currency ~ '^[A-Z]{3}$'),
  data_source text not null default 'manual' check (data_source in ('manual', 'observed')),
  main_price numeric(14, 2) not null default 0 check (main_price >= 0),
  estimated_avg_ticket numeric(14, 2) not null default 0 check (estimated_avg_ticket >= 0),
  net_percent numeric(6, 2) not null default 100 check (net_percent >= 0 and net_percent <= 100),
  revenue_is_already_net boolean not null default false,
  platform_fee_percent numeric(6, 2) not null default 0 check (platform_fee_percent >= 0 and platform_fee_percent <= 100),
  platform_fee_fixed numeric(14, 2) not null default 0 check (platform_fee_fixed >= 0),
  tax_percent numeric(6, 2) not null default 0 check (tax_percent >= 0 and tax_percent <= 100),
  other_cost_per_sale numeric(14, 2) not null default 0 check (other_cost_per_sale >= 0),
  desired_margin_percent numeric(6, 2) not null default 20 check (desired_margin_percent >= 0 and desired_margin_percent < 100),
  test_spend_limit numeric(14, 2) not null default 150 check (test_spend_limit >= 0),
  min_data_spend numeric(14, 2) not null default 50 check (min_data_spend >= 0),
  min_data_clicks integer not null default 50 check (min_data_clicks >= 0),
  min_data_purchases integer not null default 5 check (min_data_purchases >= 0),
  baseline_params jsonb not null default '{}'::jsonb,
  thresholds jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dashboard_id, offer_name)
);

alter table public.intelligence_offers enable row level security;

drop policy if exists intelligence_offers_own on public.intelligence_offers;
create policy intelligence_offers_own
  on public.intelligence_offers
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on public.intelligence_offers from anon;
grant select, insert, update, delete on public.intelligence_offers to authenticated;
grant select, insert, update, delete on public.intelligence_offers to service_role;

create index if not exists intelligence_offers_scope_idx
  on public.intelligence_offers (user_id, dashboard_id, updated_at desc);

-- =============================================================================
-- PLANO DE ROLLBACK (somente se necessário reverter):
--   DROP TABLE IF EXISTS public.intelligence_offers;
-- =============================================================================

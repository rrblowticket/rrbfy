-- Migração 009: Diagnóstico 2.0 por Criativo (Rodadas de Teste, Preferências e Nullable CSV)
-- Compatível com Supabase / PostgreSQL. Aditiva, não destrutiva e idempotente.

-- ============================================================================
-- 1. Suporte em meta_metrics para diferenciar IC não medido e CSV sem compras
-- ============================================================================
alter table public.meta_metrics
  add column if not exists ic_measured boolean;

alter table public.meta_metrics
  alter column meta_purchases drop not null,
  alter column meta_purchases drop default;

-- ============================================================================
-- 2. Rodadas de teste locais/por produto (sem alterar orçamento da Meta)
-- ============================================================================
create table if not exists public.diagnostic_test_rounds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  name text not null,
  product_key text not null default 'default',
  product_name text,
  account_id uuid,
  campaign_id text,
  participant_ad_keys text[] not null default '{}',
  started_at date not null default current_date,
  ended_at date,
  status text not null default 'running'
    check (status in ('running', 'completed', 'paused', 'inconclusive')),
  cpa_target numeric(14, 2),
  ad_spend_limit numeric(14, 2),
  total_spend_limit numeric(14, 2),
  planned_daily_budget_per_ad numeric(14, 2),
  planned_days integer,
  hypothesis text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_diagnostic_test_rounds_user_dash
  on public.diagnostic_test_rounds(user_id, dashboard_id, created_at desc);

alter table public.diagnostic_test_rounds enable row level security;

drop policy if exists "diagnostic_test_rounds_own" on public.diagnostic_test_rounds;
create policy "diagnostic_test_rounds_own" on public.diagnostic_test_rounds
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 3. Preferências persistidas do Diagnóstico por usuário e dashboard
-- ============================================================================
create table if not exists public.diagnostic_user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  dashboard_key text not null default 'default',
  preferences jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint diagnostic_user_preferences_user_dash_key unique (user_id, dashboard_key)
);

alter table public.diagnostic_user_preferences enable row level security;

drop policy if exists "diagnostic_user_preferences_own" on public.diagnostic_user_preferences;
create policy "diagnostic_user_preferences_own" on public.diagnostic_user_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- ESTRATÉGIA DE REVERSÃO (ROLLBACK) — executar somente se desejar reverter a 009
-- ============================================================================
-- drop policy if exists "diagnostic_user_preferences_own" on public.diagnostic_user_preferences;
-- drop table if exists public.diagnostic_user_preferences;
-- drop policy if exists "diagnostic_test_rounds_own" on public.diagnostic_test_rounds;
-- drop table if exists public.diagnostic_test_rounds;
-- update public.meta_metrics set meta_purchases = 0 where meta_purchases is null;
-- alter table public.meta_metrics alter column meta_purchases set default 0, alter column meta_purchases set not null;
-- alter table public.meta_metrics drop column if exists ic_measured;

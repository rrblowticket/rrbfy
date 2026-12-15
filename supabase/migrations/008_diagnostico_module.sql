-- Migração 008: Estrutura não destrutiva para o módulo Diagnóstico
-- Compatível com Supabase / PostgreSQL. Segura para executar mais de uma vez.

-- ============================================================================
-- 1. Colunas extras de entrega, vídeo, status e criativo em meta_metrics
-- ============================================================================
alter table public.meta_metrics
  add column if not exists total_clicks integer not null default 0,
  add column if not exists outbound_clicks integer,
  add column if not exists video_plays integer,
  add column if not exists video_3s_views integer,
  add column if not exists thruplays integer,
  add column if not exists video_avg_time_sec numeric(10, 2),
  add column if not exists video_p25 integer,
  add column if not exists video_p50 integer,
  add column if not exists video_p75 integer,
  add column if not exists video_p95 integer,
  add column if not exists video_p100 integer,
  add column if not exists meta_purchases integer not null default 0,
  add column if not exists meta_purchase_value numeric(14, 2) not null default 0,
  add column if not exists effective_status text,
  add column if not exists paused_at timestamptz,
  add column if not exists budget_type text,
  add column if not exists creative_format text,
  add column if not exists thumbnail_url text,
  add column if not exists video_duration_sec integer;

-- ============================================================================
-- 2. Perfis financeiros, metas, limites de teste e referências por produto
-- ============================================================================
create table if not exists public.product_financial_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  product_key text not null,
  product_name text not null,
  external_product_id text,
  offer_codes text[] not null default '{}',
  plan_prices numeric(14, 2)[] not null default '{}',
  net_revenue_per_order numeric(14, 2),
  target_margin_pct numeric(6, 2) not null default 20,
  additional_variable_cost numeric(14, 2) not null default 0,
  media_cost_multiplier numeric(6, 4) not null default 1,
  cpa_target numeric(14, 2),
  ad_test_limit numeric(14, 2),
  campaign_test_limit numeric(14, 2),
  limit_is_media_only boolean not null default true,
  attribution_window_days integer not null default 7,
  loss_tolerance numeric(14, 2) not null default 0,
  commercial_coverage_start date,
  is_reference_activated boolean not null default true,
  reference_notes text,
  benchmarks jsonb not null default '{}'::jsonb,
  sufficiency jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_product_financial_profiles_unique
  on public.product_financial_profiles(
    user_id,
    coalesce(dashboard_id, '00000000-0000-0000-0000-000000000000'::uuid),
    product_key
  );

alter table public.product_financial_profiles enable row level security;

drop policy if exists "product_financial_profiles_own" on public.product_financial_profiles;
create policy "product_financial_profiles_own" on public.product_financial_profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 3. Registro de hipóteses, testes de criativos e alterações
-- ============================================================================
create table if not exists public.campaign_experiments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  campaign_id text,
  adset_id text,
  ad_id text,
  hypothesis text not null,
  creative_name text,
  hook_description text,
  persona_target text,
  attracted_audience_note text,
  page_version text,
  started_at date not null default current_date,
  max_investment numeric(14, 2),
  budget_mode text,
  change_made text,
  outcome_status text not null default 'running'
    check (outcome_status in ('running', 'promising', 'winner', 'paused', 'inconclusive')),
  result_notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_campaign_experiments_user_dash
  on public.campaign_experiments(user_id, dashboard_id, created_at desc);

alter table public.campaign_experiments enable row level security;

drop policy if exists "campaign_experiments_own" on public.campaign_experiments;
create policy "campaign_experiments_own" on public.campaign_experiments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================================
-- 4. Telemetria opcional de etapas na página externa (consentida e sem PII)
-- ============================================================================
create table if not exists public.page_telemetry_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  pixel_config_id uuid references public.pixels_config(id) on delete set null,
  session_key text not null,
  page_url text,
  page_version text,
  utm_campaign text,
  utm_medium text,
  utm_content text,
  utm_term text,
  stage text not null,
  plan_slot text,
  occurred_at timestamptz not null default now()
);

create unique index if not exists idx_page_telemetry_unique
  on public.page_telemetry_events(user_id, session_key, stage, coalesce(plan_slot, ''));

create index if not exists idx_page_telemetry_user_time
  on public.page_telemetry_events(user_id, dashboard_id, occurred_at desc);

alter table public.page_telemetry_events enable row level security;

drop policy if exists "page_telemetry_events_select_own" on public.page_telemetry_events;
create policy "page_telemetry_events_select_own" on public.page_telemetry_events
  for select using (auth.uid() = user_id);

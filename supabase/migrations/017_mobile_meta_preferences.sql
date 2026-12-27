-- =============================================================================
-- Migration 017 (branch feat/rrbfy-mobile):
-- Preferências mobile/desktop de métricas Meta + auditoria de alterações reais
--
-- Renumerada para 017 após merge com main (013..016 pertencem ao motor
-- universal de rastreamento).
--
-- SEGURA E REVERSÍVEL: não altera nenhuma tabela existente de produção,
-- não toca no motor de rastreamento, pixels, CAPI, UTMs ou webhooks.
-- Aplicar inicialmente apenas em STAGING antes de qualquer publicação.
-- =============================================================================

-- 1. Preferências de colunas/métricas e exibição de criativos por usuário + dashboard + nível
create table if not exists public.user_meta_ui_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  level text not null check (level in ('accounts', 'campaigns', 'adsets', 'ads')),
  visible_columns text[] not null default '{}'::text[],
  show_creatives boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (user_id, dashboard_id, level)
);

alter table public.user_meta_ui_preferences enable row level security;

drop policy if exists user_meta_ui_preferences_own on public.user_meta_ui_preferences;
create policy user_meta_ui_preferences_own
  on public.user_meta_ui_preferences
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.user_meta_ui_preferences to authenticated;
grant select, insert, update, delete on public.user_meta_ui_preferences to service_role;

create index if not exists user_meta_ui_preferences_lookup_idx
  on public.user_meta_ui_preferences (user_id, dashboard_id);

-- 2. Log de auditoria para alterações de orçamento e pausa/reativação na Meta.
--    Nunca armazena tokens, credenciais ou dados pessoais.
--    ESCRITA EXCLUSIVA PELO BACKEND (service_role): clientes autenticados não
--    podem fabricar ou alterar registros de auditoria.
create table if not exists public.meta_management_audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete set null,
  ad_account_id text not null,
  ad_account_record_id uuid references public.ad_accounts(id) on delete set null,
  object_type text not null check (object_type in ('campaign', 'adset', 'ad')),
  object_id text not null,
  object_name text,
  action text not null check (action in ('update_budget', 'update_status')),
  previous_state jsonb not null default '{}'::jsonb,
  new_state jsonb not null default '{}'::jsonb,
  result_status text not null check (result_status in ('success', 'rejected', 'error', 'indeterminate')),
  error_code text,
  created_at timestamptz not null default now()
);

alter table public.meta_management_audit_logs enable row level security;

drop policy if exists meta_management_audit_logs_select_own on public.meta_management_audit_logs;
create policy meta_management_audit_logs_select_own
  on public.meta_management_audit_logs
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists meta_management_audit_logs_insert_own on public.meta_management_audit_logs;

revoke all on public.meta_management_audit_logs from anon, authenticated;
grant select on public.meta_management_audit_logs to authenticated;
grant select, insert, update, delete on public.meta_management_audit_logs to service_role;

create index if not exists meta_management_audit_logs_lookup_idx
  on public.meta_management_audit_logs (user_id, dashboard_id, created_at desc);

-- =============================================================================
-- PLANO DE ROLLBACK (somente se necessário reverter):
--   DROP TABLE IF EXISTS public.meta_management_audit_logs;
--   DROP TABLE IF EXISTS public.user_meta_ui_preferences;
-- =============================================================================

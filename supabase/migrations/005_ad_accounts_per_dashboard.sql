-- Migração 005: Permitir a mesma conta de anúncio em múltiplos dashboards de forma independente
-- Execute no SQL Editor do Supabase.

alter table public.ad_accounts
  drop constraint if exists ad_accounts_user_id_platform_account_id_key;

create unique index if not exists idx_ad_accounts_dashboard_unique
  on public.ad_accounts(user_id, coalesce(dashboard_id, '00000000-0000-0000-0000-000000000000'::uuid), platform, account_id);

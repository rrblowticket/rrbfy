-- Migração 010: Persistir Portfólio Empresarial (BM) nas contas de anúncio Meta
-- Execute no SQL Editor do Supabase (opcional — a descoberta ao vivo já funciona sem ela).

alter table public.ad_accounts
  add column if not exists business_id text,
  add column if not exists business_name text;

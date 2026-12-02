-- Migração 003: Campos do Wizard, credenciais Hotmart (Client ID/Secret) e estado de rastreamento por Dashboard
-- Execute no SQL Editor do Supabase.

alter table public.dashboards
  add column if not exists wizard_step integer not null default 1,
  add column if not exists ad_platforms text[] not null default '{}',
  add column if not exists strategies text[] not null default '{}',
  add column if not exists scripts_installed boolean not null default false,
  add column if not exists utms_confirmed boolean not null default false,
  add column if not exists diagnostic_status text not null default 'pending';

alter table public.ad_accounts
  add column if not exists dashboard_id uuid references public.dashboards(id) on delete set null,
  add column if not exists profile_name text,
  add column if not exists selected boolean not null default false,
  add column if not exists token_expires_at timestamptz;

alter table public.webhooks_config
  add column if not exists dashboard_id uuid references public.dashboards(id) on delete set null,
  add column if not exists client_id text,
  add column if not exists client_secret text,
  add column if not exists hottok text;

alter table public.pixels_config
  add column if not exists dashboard_id uuid references public.dashboards(id) on delete set null,
  add column if not exists delivery_method text not null default 'both' check (delivery_method in ('browser', 'server', 'both')),
  add column if not exists domain_verified boolean not null default false;

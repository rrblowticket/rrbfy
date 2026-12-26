-- =============================================================================
-- Migration 013: Universal Tracking Engine (Etapas 2, 3, 4, 6, 7, 8)
-- Additive, non-destructive and backward-compatible with existing data.
--
-- Application order: apply AFTER migrations 001..012.
-- Does NOT modify or drop any existing column, table or policy.
--
-- Safe rollback (manual, only if needed before production data relies on it):
--   drop table if exists public.pixel_event_logs;
--   drop table if exists public.tracking_attribution_contexts;
--   alter table public.pixels_config
--     drop column if exists allowed_domains,
--     drop column if exists ad_account_id,
--     drop column if exists pixel_credentials,
--     drop column if exists connection_status,
--     drop column if exists is_dedicated_test,
--     drop column if exists lead_rule_type,
--     drop column if exists lead_rule_value,
--     drop column if exists atc_rule_type,
--     drop column if exists atc_rule_value,
--     drop column if exists last_validated_at,
--     drop column if exists last_activity_at;
-- =============================================================================

-- 1. Extend public.pixels_config with authorized domains, optional per-pixel
--    credentials, explicit connection status, dedicated test marker, real-action
--    rules for Lead / AddToCart, and activity timestamps.
alter table public.pixels_config
  add column if not exists allowed_domains text[] not null default '{}',
  add column if not exists ad_account_id uuid references public.ad_accounts(id) on delete set null,
  add column if not exists pixel_credentials jsonb not null default '[]'::jsonb,
  add column if not exists connection_status text not null default 'registered',
  add column if not exists is_dedicated_test boolean not null default false,
  add column if not exists lead_rule_type text not null default 'form_submit',
  add column if not exists lead_rule_value text,
  add column if not exists atc_rule_type text not null default 'css_selector',
  add column if not exists atc_rule_value text,
  add column if not exists last_validated_at timestamptz,
  add column if not exists last_activity_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'pixels_config_connection_status_check'
      and conrelid = 'public.pixels_config'::regclass
  ) then
    alter table public.pixels_config
      add constraint pixels_config_connection_status_check
      check (connection_status in (
        'registered',
        'pending',
        'invalid_token',
        'incomplete',
        'script_installed',
        'validated',
        'inactive'
      ));
  end if;
end $$;

create index if not exists pixels_config_dashboard_status_idx
  on public.pixels_config(dashboard_id, status);

-- 2. Server-only first-party visitor attribution context used to enrich real
--    Purchase CAPI events with legitimate fbp, fbc, source_url, IP and UA.
--    Keyed by an opaque non-guessable token (rctx_<hex>).
create table if not exists public.tracking_attribution_contexts (
  id uuid primary key default gen_random_uuid(),
  context_token text not null unique,
  user_id uuid not null references auth.users(id) on delete cascade,
  dashboard_id uuid not null references public.dashboards(id) on delete cascade,
  pixel_config_id uuid not null references public.pixels_config(id) on delete cascade,
  source_url text not null,
  source_domain text not null,
  fbp text,
  fbc text,
  client_ip_address text,
  client_user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

alter table public.tracking_attribution_contexts enable row level security;
revoke all on public.tracking_attribution_contexts from public, anon, authenticated;
grant select, insert, update, delete on public.tracking_attribution_contexts to service_role;

create index if not exists tracking_attribution_contexts_lookup_idx
  on public.tracking_attribution_contexts(user_id, dashboard_id, context_token);
create index if not exists tracking_attribution_contexts_expires_idx
  on public.tracking_attribution_contexts(expires_at);

-- 3. Sanitized per-pixel event monitoring and durable idempotency ledger.
--    Stores NO access tokens, NO emails, NO phone numbers, NO IP addresses.
create table if not exists public.pixel_event_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dashboard_id uuid references public.dashboards(id) on delete cascade,
  pixel_config_id uuid not null references public.pixels_config(id) on delete cascade,
  pixel_id text not null,
  event_name text not null check (event_name in (
    'PageView',
    'InitiateCheckout',
    'Lead',
    'AddToCart',
    'Purchase',
    'RRBFYDiagnostic',
    'ScriptLoaded'
  )),
  event_id text not null,
  channel text not null check (channel in ('browser', 'server')),
  delivery_status text not null check (delivery_status in (
    'captured',
    'received',
    'accepted',
    'rejected',
    'rate_limited',
    'unavailable',
    'duplicate',
    'ambiguous_blocked'
  )),
  is_test boolean not null default false,
  source_domain text,
  http_status integer,
  events_received integer,
  meta_error_code integer,
  meta_error_subcode integer,
  fbtrace_id text,
  diagnostic_note text,
  created_at timestamptz not null default now(),
  unique (pixel_config_id, pixel_id, event_name, event_id, channel)
);

alter table public.pixel_event_logs enable row level security;
revoke all on public.pixel_event_logs from public, anon, authenticated;
grant select on public.pixel_event_logs to authenticated;
grant select, insert, update, delete on public.pixel_event_logs to service_role;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and tablename = 'pixel_event_logs'
      and policyname = 'pixel_event_logs_select_own'
  ) then
    create policy pixel_event_logs_select_own
      on public.pixel_event_logs
      for select
      to authenticated
      using (auth.uid() = user_id);
  end if;
end $$;

create index if not exists pixel_event_logs_config_created_idx
  on public.pixel_event_logs(pixel_config_id, created_at desc);
create index if not exists pixel_event_logs_dashboard_created_idx
  on public.pixel_event_logs(dashboard_id, created_at desc);

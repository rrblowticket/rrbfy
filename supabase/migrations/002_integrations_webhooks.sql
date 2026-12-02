-- Migração 002: Campos CAPI em pixels_config e tabela webhook_events
-- Execute no SQL Editor do Supabase se você já rodou o schema.sql anterior.

alter table public.pixels_config
  add column if not exists access_token text,
  add column if not exists test_event_code text;

create table if not exists public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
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

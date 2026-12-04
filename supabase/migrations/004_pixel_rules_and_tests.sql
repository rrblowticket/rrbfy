-- Migração 004: Regras de eventos no pixels_config (Lead, AddToCart, InitiateCheckout, Purchase)
-- Execute no SQL Editor do Supabase.

alter table public.pixels_config
  add column if not exists nickname text,
  add column if not exists lead_enabled boolean not null default false,
  add column if not exists atc_enabled boolean not null default false,
  add column if not exists ic_enabled boolean not null default true,
  add column if not exists ic_rule_type text not null default 'contains_text',
  add column if not exists ic_button_text text default 'QUERO APROVEITAR',
  add column if not exists purchase_send_mode text not null default 'approved_only',
  add column if not exists purchase_value_mode text not null default 'sale_value';

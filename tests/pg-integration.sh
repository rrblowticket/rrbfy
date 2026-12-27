#!/usr/bin/env bash
set -euo pipefail

# Real PostgreSQL integration test for RRBFY tracking migrations 013 -> 014 -> 015 -> 016.
# Requires either an existing Postgres connection via PGURL or Docker.
# Never targets remote/production databases.

CONTAINER_NAME="rrbfy-pg-test-$$"
CLEANUP_DOCKER=0

cleanup() {
  if [[ "$CLEANUP_DOCKER" -eq 1 ]]; then
    docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT

if [[ -z "${PGURL:-}" ]]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: Set PGURL or install docker to run PostgreSQL integration tests." >&2
    exit 1
  fi
  CLEANUP_DOCKER=1
  docker run -d --name "$CONTAINER_NAME" \
    -e POSTGRES_PASSWORD=postgres \
    -e POSTGRES_DB=rrbfy_test \
    -p 127.0.0.1:55432:5432 \
    postgres:16-alpine >/dev/null
  echo "Waiting for PostgreSQL container..."
  for i in $(seq 1 30); do
    if docker exec "$CONTAINER_NAME" pg_isready -U postgres -d rrbfy_test >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
  PSQL=(docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U postgres -d rrbfy_test)
else
  PSQL=(psql -v ON_ERROR_STOP=1 "$PGURL")
fi

# Minimal Supabase-like bootstrap (roles, auth.users, dashboards, ad_accounts, pixels_config base table)
"${PSQL[@]}" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE TABLE public.dashboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL
);
CREATE TABLE public.ad_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dashboard_id uuid REFERENCES public.dashboards(id) ON DELETE CASCADE,
  name text NOT NULL
);
CREATE TABLE public.pixels_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  dashboard_id uuid REFERENCES public.dashboards(id) ON DELETE CASCADE,
  platform text NOT NULL DEFAULT 'meta',
  name text NOT NULL,
  pixel_id text NOT NULL,
  access_token text,
  nickname text,
  product_name text,
  test_event_code text,
  delivery_method text NOT NULL DEFAULT 'both',
  domain_verified boolean NOT NULL DEFAULT false,
  lead_enabled boolean NOT NULL DEFAULT false,
  atc_enabled boolean NOT NULL DEFAULT false,
  ic_enabled boolean NOT NULL DEFAULT true,
  ic_rule_type text NOT NULL DEFAULT 'contains_text',
  ic_button_text text NOT NULL DEFAULT 'QUERO APROVEITAR',
  purchase_send_mode text NOT NULL DEFAULT 'approved_only',
  purchase_value_mode text NOT NULL DEFAULT 'sale_value',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pixels_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboards TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ad_accounts TO authenticated;
INSERT INTO auth.users (id) VALUES
  ('11111111-1111-4111-8111-111111111111'),
  ('22222222-2222-4222-8222-222222222222');
INSERT INTO public.dashboards (id, user_id, name) VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'Dash 1'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '22222222-2222-4222-8222-222222222222', 'Dash 2');
INSERT INTO public.ad_accounts (id, user_id, dashboard_id, name) VALUES
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Acct 1');
SQL

# Apply migrations in exact order
for mig in \
  supabase/migrations/013_universal_tracking_engine.sql \
  supabase/migrations/014_tracking_hardening.sql \
  supabase/migrations/015_third_round_hardening.sql \
  supabase/migrations/016_atomic_pixel_persistence.sql; do
  echo "Applying $mig..."
  "${PSQL[@]}" < "$mig" >/dev/null
done

echo "Running effective privilege, atomic RPC, token rotation/revocation, and context isolation checks..."
"${PSQL[@]}" <<'SQL'
DO $$
DECLARE
  v_anon_sec boolean;
  v_auth_sec boolean;
  v_auth_sel_tok boolean;
  v_auth_sel_creds boolean;
  v_auth_upd_val boolean;
  v_auth_upd_conn boolean;
  v_auth_sel_name boolean;
  v_px1 jsonb;
  v_px2 jsonb;
  v_px1_id uuid;
  v_px2_id uuid;
  v_tok text;
  v_failed boolean;
BEGIN
  -- 1. Effective privilege assertions
  SELECT has_table_privilege('anon', 'public.pixel_secrets', 'SELECT') INTO v_anon_sec;
  SELECT has_table_privilege('authenticated', 'public.pixel_secrets', 'SELECT') INTO v_auth_sec;
  SELECT has_column_privilege('authenticated', 'public.pixels_config', 'access_token', 'SELECT') INTO v_auth_sel_tok;
  SELECT has_column_privilege('authenticated', 'public.pixels_config', 'pixel_credentials', 'SELECT') INTO v_auth_sel_creds;
  SELECT has_column_privilege('authenticated', 'public.pixels_config', 'validated_pixel_ids', 'UPDATE') INTO v_auth_upd_val;
  SELECT has_column_privilege('authenticated', 'public.pixels_config', 'connection_status', 'UPDATE') INTO v_auth_upd_conn;
  SELECT has_column_privilege('authenticated', 'public.pixels_config', 'name', 'SELECT') INTO v_auth_sel_name;

  IF v_anon_sec OR v_auth_sec OR v_auth_sel_tok OR v_auth_sel_creds OR v_auth_upd_val OR v_auth_upd_conn OR NOT v_auth_sel_name THEN
    RAISE EXCEPTION 'PRIVILEGE_CHECK_FAILED: anon_sec=%, auth_sec=%, sel_tok=%, sel_creds=%, upd_val=%, upd_conn=%, sel_name=%',
      v_anon_sec, v_auth_sec, v_auth_sel_tok, v_auth_sel_creds, v_auth_upd_val, v_auth_upd_conn, v_auth_sel_name;
  END IF;

  -- 2. Atomic create (pixel 1 + secret)
  v_px1 := public.rrbfy_create_pixel_atomic(
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"name":"Pixel A","pixel_id":"1111111111","product_name":"Produto A","ad_account_id":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","allowed_domains":["loja.vercel.app"],"validated_pixel_ids":["1111111111"],"connection_status":"registered"}'::jsonb,
    'synthetic-token-v1',
    '[{"pixel_id":"1111111111","access_token":"synthetic-per-pixel-v1"}]'::jsonb
  );
  v_px1_id := (v_px1->>'id')::uuid;

  SELECT shared_access_token INTO v_tok FROM public.pixel_secrets WHERE pixel_config_id = v_px1_id;
  IF v_tok <> 'synthetic-token-v1' THEN
    RAISE EXCEPTION 'CREATE_SECRET_MISMATCH';
  END IF;

  -- 3. Atomic create rollback on cross-user dashboard (must NOT leave partial row)
  v_failed := false;
  BEGIN
    PERFORM public.rrbfy_create_pixel_atomic(
      '11111111-1111-4111-8111-111111111111',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      '{"name":"Evil","pixel_id":"9999999999"}'::jsonb,
      'evil-tok',
      '[]'::jsonb
    );
  EXCEPTION WHEN insufficient_privilege THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'CROSS_DASHBOARD_CREATE_NOT_BLOCKED';
  END IF;

  -- 4. Atomic update (token rotation)
  PERFORM public.rrbfy_update_pixel_atomic(
    v_px1_id,
    '11111111-1111-4111-8111-111111111111',
    '{"name":"Pixel A Renamed","pixel_id":"1111111111","product_name":"Produto A","allowed_domains":["loja.vercel.app"],"validated_pixel_ids":["1111111111"],"connection_status":"validated"}'::jsonb,
    true,
    'synthetic-token-v2',
    '[]'::jsonb
  );
  SELECT shared_access_token INTO v_tok FROM public.pixel_secrets WHERE pixel_config_id = v_px1_id;
  IF v_tok <> 'synthetic-token-v2' THEN
    RAISE EXCEPTION 'ROTATE_SECRET_MISMATCH';
  END IF;

  -- 5. Atomic update (token revocation)
  PERFORM public.rrbfy_update_pixel_atomic(
    v_px1_id,
    '11111111-1111-4111-8111-111111111111',
    '{"name":"Pixel A Renamed","pixel_id":"1111111111","product_name":"Produto A","allowed_domains":["loja.vercel.app"],"validated_pixel_ids":[],"connection_status":"incomplete"}'::jsonb,
    true,
    NULL,
    '[]'::jsonb
  );
  SELECT shared_access_token INTO v_tok FROM public.pixel_secrets WHERE pixel_config_id = v_px1_id;
  IF v_tok IS NOT NULL THEN
    RAISE EXCEPTION 'REVOKE_SECRET_FAILED';
  END IF;

  -- 6. Shared context_token across two configs in same dashboard succeeds (013 unique constraint dropped!)
  v_px2 := public.rrbfy_create_pixel_atomic(
    '11111111-1111-4111-8111-111111111111',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '{"name":"Pixel B","pixel_id":"2222222222","product_name":"Produto B","allowed_domains":["loja.vercel.app"],"validated_pixel_ids":["2222222222"],"connection_status":"registered"}'::jsonb,
    'synthetic-token-b',
    '[]'::jsonb
  );
  v_px2_id := (v_px2->>'id')::uuid;

  INSERT INTO public.tracking_attribution_contexts (context_token, user_id, dashboard_id, pixel_config_id, source_url, source_domain)
  VALUES
    ('rctx_0123456789abcdef0123', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_px1_id, 'https://loja.vercel.app/', 'loja.vercel.app'),
    ('rctx_0123456789abcdef0123', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_px2_id, 'https://loja.vercel.app/', 'loja.vercel.app');

  -- 7. Immutable ownership trigger blocks changing owner
  v_failed := false;
  BEGIN
    UPDATE public.tracking_attribution_contexts
    SET user_id = '22222222-2222-4222-8222-222222222222'
    WHERE pixel_config_id = v_px1_id;
  EXCEPTION WHEN raise_exception THEN
    v_failed := true;
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'IMMUTABLE_OWNER_TRIGGER_FAILED';
  END IF;

  RAISE NOTICE 'ALL_PG_INTEGRATION_CHECKS_PASSED';
END $$;
SQL
echo "OK: PostgreSQL integration tests passed!"

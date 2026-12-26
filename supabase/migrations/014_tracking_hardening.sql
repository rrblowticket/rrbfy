-- =============================================================================
-- Migration 014: Hardening do Motor Universal de Rastreamento RRBFY
-- Segunda Rodada de Correções (Auditoria Independente)
--
-- Pré-requisito: Migration 013 (013_universal_tracking_engine.sql) aplicada.
-- NÃO executa alterações destrutivas em dados existentes.
--
-- Principais garantias adicionadas:
-- 1. Sessões de teste efêmeras 100% server-side (`pixel_test_sessions`) com
--    chaves opacas (hash SHA-256), expiração efetiva e encerramento explícito.
--    Nunca expõe user_id, dashboard_id ou código TEST em URLs públicas.
-- 2. Isolamento de atribuição por instalação (`tracking_attribution_contexts`):
--    unicidade por `(pixel_config_id, context_token)` + trigger que impede
--    alteração de `user_id`, `dashboard_id` ou `pixel_config_id`.
-- 3. Proteção real de segredos na Data API do Supabase:
--    - Tabela `pixel_secrets` acessível EXCLUSIVAMENTE via `service_role`.
--    - Revogação de SELECT nas colunas legadas `access_token` e
--      `pixel_credentials` de `pixels_config` para roles `authenticated`/`anon`.
--    - Backfill não-destrutivo dos segredos existentes para `pixel_secrets`.
--    - Coluna `validated_pixel_ids` para rastrear explicitamente quais Pixel IDs
--      tiveram credencial validada (proíbe fallback cego em múltiplos destinos).
-- 4. Confiabilidade do Monitor (`pixel_event_logs`):
--    - Coluna `test_session_id` para filtrar eventos exclusivamente pela sessão.
--    - Novos estados: `sent`, `inconclusive`, `expired_window`.
--    - Trigger que impede rebaixamento de registros `accepted` (ex.: tentativa
--      duplicada nunca sobrescreve uma entrega já aceita pela Meta).
-- 5. Rate limiting distribuído serverless (`rate_limit_buckets` + RPC
--    `rrbfy_rate_limit_hit`).
-- 6. Retenção real e limpeza de registros expirados
--    (`purge_expired_tracking_contexts()` + agendamento opcional via `pg_cron`).
-- 7. Estratégia segura e explícita (sem hardcode no motor e sem classificação
--    automática por `test_event_code`) para preservar pixels dedicados de teste.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Sessões temporárias de teste (server-side, opacas, service_role only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pixel_test_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_key_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL,
  dashboard_id uuid NOT NULL,
  pixel_config_id uuid NOT NULL REFERENCES public.pixels_config(id) ON DELETE CASCADE,
  pixel_id text NOT NULL,
  target_origin text NOT NULL,
  test_event_code text NOT NULL,
  expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pixel_test_sessions_lookup
  ON public.pixel_test_sessions (pixel_config_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_pixel_test_sessions_expiry
  ON public.pixel_test_sessions (expires_at);

ALTER TABLE public.pixel_test_sessions ENABLE ROW LEVEL SECURITY;
-- Sem políticas para authenticated/anon: acesso estrito ao backend (service_role).

-- ---------------------------------------------------------------------------
-- 2. Proteção de segredos de Pixel (`pixel_secrets`, service_role only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pixel_secrets (
  pixel_config_id uuid PRIMARY KEY REFERENCES public.pixels_config(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  shared_access_token text,
  pixel_credentials jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pixel_secrets_user
  ON public.pixel_secrets (user_id);

ALTER TABLE public.pixel_secrets ENABLE ROW LEVEL SECURITY;
-- Sem políticas para authenticated/anon: tokens CAPI nunca são legíveis pela Data API.

-- Metadado não-sensível na tabela pixels_config: quais Pixel IDs tiveram
-- credencial explicitamente validada ou vinculada.
ALTER TABLE public.pixels_config
  ADD COLUMN IF NOT EXISTS validated_pixel_ids text[] NOT NULL DEFAULT '{}'::text[];

-- Backfill não-destrutivo de segredos existentes para `pixel_secrets`
INSERT INTO public.pixel_secrets (pixel_config_id, user_id, shared_access_token, pixel_credentials)
SELECT
  id,
  user_id,
  access_token,
  COALESCE(pixel_credentials, '[]'::jsonb)
FROM public.pixels_config
WHERE user_id IS NOT NULL
  AND (access_token IS NOT NULL OR (pixel_credentials IS NOT NULL AND pixel_credentials <> '[]'::jsonb))
ON CONFLICT (pixel_config_id) DO NOTHING;

-- Revoga leitura direta das colunas sensíveis na tabela pixels_config pela Data API.
-- Leitura de segredos passa a ocorrer exclusivamente no servidor via service_role.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pixels_config'
      AND column_name = 'access_token'
  ) THEN
    REVOKE SELECT (access_token) ON public.pixels_config FROM authenticated, anon;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'pixels_config'
      AND column_name = 'pixel_credentials'
  ) THEN
    REVOKE SELECT (pixel_credentials) ON public.pixels_config FROM authenticated, anon;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Isolamento imutável de contextos de atribuição por configuração
-- ---------------------------------------------------------------------------
ALTER TABLE public.tracking_attribution_contexts
  ADD COLUMN IF NOT EXISTS campaign_key text;

-- Substitui unicidade global por context_token por unicidade escopada à configuração
DROP INDEX IF EXISTS public.idx_tracking_ctx_token;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_ctx_config_token
  ON public.tracking_attribution_contexts (pixel_config_id, context_token);

CREATE INDEX IF NOT EXISTS idx_tracking_ctx_user_dash_token
  ON public.tracking_attribution_contexts (user_id, dashboard_id, context_token);

CREATE OR REPLACE FUNCTION public.enforce_tracking_ctx_immutable_owner()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.dashboard_id IS DISTINCT FROM OLD.dashboard_id
     OR NEW.pixel_config_id IS DISTINCT FROM OLD.pixel_config_id THEN
    RAISE EXCEPTION 'tracking_attribution_contexts ownership is immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tracking_ctx_immutable_owner
  ON public.tracking_attribution_contexts;

CREATE TRIGGER trg_tracking_ctx_immutable_owner
  BEFORE UPDATE ON public.tracking_attribution_contexts
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_tracking_ctx_immutable_owner();

-- ---------------------------------------------------------------------------
-- 4. Monitor confiável (`pixel_event_logs`): sessão, estados e imutabilidade de `accepted`
-- ---------------------------------------------------------------------------
ALTER TABLE public.pixel_event_logs
  ADD COLUMN IF NOT EXISTS test_session_id uuid REFERENCES public.pixel_test_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pixel_event_logs_session
  ON public.pixel_event_logs (pixel_config_id, test_session_id, created_at DESC)
  WHERE test_session_id IS NOT NULL;

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  WHERE nsp.nspname = 'public'
    AND rel.relname = 'pixel_event_logs'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) LIKE '%delivery_status%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.pixel_event_logs DROP CONSTRAINT %I', constraint_name);
  END IF;

  ALTER TABLE public.pixel_event_logs
    ADD CONSTRAINT pixel_event_logs_delivery_status_check
    CHECK (delivery_status IN (
      'received',
      'sent',
      'accepted',
      'rejected',
      'duplicate',
      'rate_limited',
      'ambiguous_blocked',
      'unavailable',
      'inconclusive',
      'expired_window',
      'captured'
    ));
END $$;

CREATE OR REPLACE FUNCTION public.prevent_pixel_event_log_accepted_downgrade()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.delivery_status = 'accepted' AND NEW.delivery_status IS DISTINCT FROM 'accepted' THEN
    NEW.delivery_status := OLD.delivery_status;
    NEW.http_status := COALESCE(OLD.http_status, NEW.http_status);
    NEW.events_received := COALESCE(OLD.events_received, NEW.events_received);
    NEW.fbtrace_id := COALESCE(OLD.fbtrace_id, NEW.fbtrace_id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_pixel_event_log_accepted_downgrade
  ON public.pixel_event_logs;

CREATE TRIGGER trg_prevent_pixel_event_log_accepted_downgrade
  BEFORE UPDATE ON public.pixel_event_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_pixel_event_log_accepted_downgrade();

-- ---------------------------------------------------------------------------
-- 5. Rate limiting distribuído (compatível com ambiente serverless)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key text PRIMARY KEY,
  hits integer NOT NULL DEFAULT 1,
  window_reset_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_reset
  ON public.rate_limit_buckets (window_reset_at);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
-- Sem políticas para authenticated/anon: acesso exclusivo via service_role.

CREATE OR REPLACE FUNCTION public.rrbfy_rate_limit_hit(
  p_key text,
  p_limit integer,
  p_window_sec integer
)
RETURNS TABLE(allowed boolean, retry_after_sec integer, current_hits integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_reset timestamptz := v_now + make_interval(secs => GREATEST(1, p_window_sec));
  v_hits integer;
  v_cur_reset timestamptz;
BEGIN
  INSERT INTO public.rate_limit_buckets (bucket_key, hits, window_reset_at)
  VALUES (p_key, 1, v_reset)
  ON CONFLICT (bucket_key) DO UPDATE
  SET
    hits = CASE
      WHEN public.rate_limit_buckets.window_reset_at <= v_now THEN 1
      ELSE public.rate_limit_buckets.hits + 1
    END,
    window_reset_at = CASE
      WHEN public.rate_limit_buckets.window_reset_at <= v_now THEN v_reset
      ELSE public.rate_limit_buckets.window_reset_at
    END
  RETURNING public.rate_limit_buckets.hits, public.rate_limit_buckets.window_reset_at
  INTO v_hits, v_cur_reset;

  IF v_hits > p_limit THEN
    allowed := false;
    retry_after_sec := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_cur_reset - v_now)))::integer);
    current_hits := v_hits;
    RETURN NEXT;
    RETURN;
  END IF;

  allowed := true;
  retry_after_sec := 0;
  current_hits := v_hits;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.rrbfy_rate_limit_hit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rrbfy_rate_limit_hit(text, integer, integer) TO service_role;

-- ---------------------------------------------------------------------------
-- 6. Retenção real: exclusão efetiva de contextos e sessões expiradas
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_expired_tracking_contexts()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ctx_deleted integer := 0;
  v_sessions_deleted integer := 0;
  v_buckets_deleted integer := 0;
BEGIN
  DELETE FROM public.tracking_attribution_contexts
  WHERE expires_at < now();
  GET DIAGNOSTICS v_ctx_deleted = ROW_COUNT;

  DELETE FROM public.pixel_test_sessions
  WHERE expires_at < now() - interval '24 hours';
  GET DIAGNOSTICS v_sessions_deleted = ROW_COUNT;

  DELETE FROM public.rate_limit_buckets
  WHERE window_reset_at < now() - interval '10 minutes';
  GET DIAGNOSTICS v_buckets_deleted = ROW_COUNT;

  RETURN jsonb_build_object(
    'contexts_deleted', v_ctx_deleted,
    'sessions_deleted', v_sessions_deleted,
    'buckets_deleted', v_buckets_deleted,
    'ran_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.purge_expired_tracking_contexts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_tracking_contexts() TO service_role;

-- Agendamento automático horário quando a extensão pg_cron estiver habilitada no projeto
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'rrbfy_purge_expired_tracking_contexts') THEN
      PERFORM cron.schedule(
        'rrbfy_purge_expired_tracking_contexts',
        '17 * * * *',
        $job$SELECT public.purge_expired_tracking_contexts();$job$
      );
    END IF;
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- Ignora silenciosamente se o papel atual não tiver privilégio sobre cron.job.
  -- O endpoint /api/cron/tracking-cleanup também executa a purga.
  NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Migração segura de pixels dedicados de teste legados (AÇÃO REVISADA)
-- ---------------------------------------------------------------------------
-- IMPORTANTE: Esta migration NÃO classifica pixels automaticamente pela presença
-- de `test_event_code` (pois um pixel de produção pode conter um código legado).
--
-- Para preservar uma configuração legada que seja comprovadamente um pixel
-- dedicado exclusivamente ao ambiente de testes, o operador autorizado pode:
--   (a) Ativar "Pixel dedicado de teste" diretamente na UI (Integrações > Pixel)
--       via ação autenticada `set_dedicated_test` (owner-only, com confirmação); OU
--   (b) Executar manualmente, após revisão, o UPDATE explícito abaixo apenas
--       para o(s) UUID(s) aprovados:
--
--   UPDATE public.pixels_config
--   SET is_dedicated_test = true
--   WHERE id IN ('<UUID_DO_PIXEL_DEDICADO_DE_TESTE_APROVADO>');
-- =============================================================================

-- =============================================================================
-- PLANO DE ROLLBACK (somente se necessário reverter 014):
--   GRANT SELECT (access_token, pixel_credentials) ON public.pixels_config TO authenticated;
--   DROP TRIGGER IF EXISTS trg_prevent_pixel_event_log_accepted_downgrade ON public.pixel_event_logs;
--   DROP FUNCTION IF EXISTS public.prevent_pixel_event_log_accepted_downgrade();
--   DROP TRIGGER IF EXISTS trg_tracking_ctx_immutable_owner ON public.tracking_attribution_contexts;
--   DROP FUNCTION IF EXISTS public.enforce_tracking_ctx_immutable_owner();
--   DROP FUNCTION IF EXISTS public.rrbfy_rate_limit_hit(text, integer, integer);
--   DROP FUNCTION IF EXISTS public.purge_expired_tracking_contexts();
--   DROP TABLE IF EXISTS public.rate_limit_buckets;
--   DROP TABLE IF EXISTS public.pixel_secrets;
--   ALTER TABLE public.pixel_event_logs DROP COLUMN IF EXISTS test_session_id;
--   DROP TABLE IF EXISTS public.pixel_test_sessions;
-- =============================================================================

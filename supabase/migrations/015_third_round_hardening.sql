-- =============================================================================
-- Migration 015: Correções da Terceira Rodada (Auditoria Independente)
--
-- Pré-requisitos: Migrations 013 e 014 aplicadas.
-- NÃO executa alterações destrutivas em registros existentes.
--
-- Correções efetivas:
-- 1. Remove a CONSTRAINT UNIQUE real em `tracking_attribution_contexts(context_token)`
--    criada pela migration 013 (o DROP INDEX da 014 não removia a constraint!).
--    Mantém unicidade escopada exclusivamente em `(pixel_config_id, context_token)`.
-- 2. Segurança EFETIVA de tokens em `pixels_config`:
--    - Em PostgreSQL, `REVOKE SELECT (col)` NÃO tem efeito se existir `GRANT SELECT`
--      no nível da tabela para `authenticated`/`anon`.
--    - Por isso, revogamos ALL no nível da tabela e concedemos SELECT/INSERT/UPDATE/DELETE
--      EXPLICITAMENTE apenas nas colunas não-sensíveis.
--    - `access_token` e `pixel_credentials` ficam inacessíveis a `public`, `anon` e `authenticated`.
--    - Metadados de validação (`validated_pixel_ids`, `last_validated_at`, `last_activity_at`)
--      ficam somente-leitura para `authenticated` (escrita exclusiva via `service_role`/backend).
-- 3. Reforço explícito de `pixel_secrets` exclusivamente para `service_role`.
-- 4. Backfill idempotente para qualquer linha legada ainda não copiada em `pixel_secrets`.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Corrigir unicidade real de `tracking_attribution_contexts`
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  con_rec record;
BEGIN
  FOR con_rec IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'tracking_attribution_contexts'
      AND con.contype = 'u'
      AND pg_get_constraintdef(con.oid) = 'UNIQUE (context_token)'
  LOOP
    EXECUTE format('ALTER TABLE public.tracking_attribution_contexts DROP CONSTRAINT %I', con_rec.conname);
  END LOOP;
END $$;

DROP INDEX IF EXISTS public.idx_tracking_ctx_token;
DROP INDEX IF EXISTS public.tracking_attribution_contexts_context_token_key;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tracking_ctx_config_token
  ON public.tracking_attribution_contexts (pixel_config_id, context_token);

-- ---------------------------------------------------------------------------
-- 2. Reforçar `pixel_secrets` como service_role-only
-- ---------------------------------------------------------------------------
ALTER TABLE public.pixel_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pixel_secrets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pixel_secrets TO service_role;

-- Backfill idempotente de segredos legados ainda não presentes em `pixel_secrets`
INSERT INTO public.pixel_secrets (pixel_config_id, user_id, shared_access_token, pixel_credentials)
SELECT
  id,
  user_id,
  access_token,
  COALESCE(pixel_credentials, '[]'::jsonb)
FROM public.pixels_config
WHERE user_id IS NOT NULL
  AND (
    (access_token IS NOT NULL AND btrim(access_token) <> '')
    OR (pixel_credentials IS NOT NULL AND pixel_credentials <> '[]'::jsonb)
  )
ON CONFLICT (pixel_config_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Segurança efetiva por coluna em `pixels_config` (revoga nível de tabela!)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.pixels_config FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pixels_config TO service_role;

-- Concede SELECT apenas nas colunas NÃO-sensíveis (exclui access_token e pixel_credentials)
DO $$
DECLARE
  sel_cols text[];
  ins_cols text[];
  upd_cols text[];
BEGIN
  SELECT array_agg(quote_ident(column_name) ORDER BY ordinal_position)
  INTO sel_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'pixels_config'
    AND column_name NOT IN ('access_token', 'pixel_credentials');

  IF sel_cols IS NOT NULL AND array_length(sel_cols, 1) > 0 THEN
    EXECUTE format('GRANT SELECT (%s) ON public.pixels_config TO authenticated', array_to_string(sel_cols, ', '));
  END IF;

  -- INSERT/UPDATE apenas em colunas configuráveis pelo usuário (bloqueia tokens legados e metadados server-only)
  SELECT array_agg(quote_ident(column_name) ORDER BY ordinal_position)
  INTO ins_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'pixels_config'
    AND column_name NOT IN (
      'access_token',
      'pixel_credentials',
      'validated_pixel_ids',
      'last_validated_at',
      'last_activity_at'
    );

  IF ins_cols IS NOT NULL AND array_length(ins_cols, 1) > 0 THEN
    EXECUTE format('GRANT INSERT (%s) ON public.pixels_config TO authenticated', array_to_string(ins_cols, ', '));
  END IF;

  SELECT array_agg(quote_ident(column_name) ORDER BY ordinal_position)
  INTO upd_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'pixels_config'
    AND column_name NOT IN (
      'id',
      'user_id',
      'created_at',
      'access_token',
      'pixel_credentials',
      'validated_pixel_ids',
      'last_validated_at',
      'last_activity_at'
    );

  IF upd_cols IS NOT NULL AND array_length(upd_cols, 1) > 0 THEN
    EXECUTE format('GRANT UPDATE (%s) ON public.pixels_config TO authenticated', array_to_string(upd_cols, ', '));
  END IF;

  GRANT DELETE ON public.pixels_config TO authenticated;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Verificação efetiva em ambiente de staging (executar manualmente):
--
-- SELECT
--   has_table_privilege('anon', 'public.pixel_secrets', 'SELECT') AS anon_secrets,
--   has_table_privilege('authenticated', 'public.pixel_secrets', 'SELECT') AS auth_secrets,
--   has_column_privilege('authenticated', 'public.pixels_config', 'access_token', 'SELECT') AS auth_sel_tok,
--   has_column_privilege('authenticated', 'public.pixels_config', 'pixel_credentials', 'SELECT') AS auth_sel_creds,
--   has_column_privilege('authenticated', 'public.pixels_config', 'validated_pixel_ids', 'UPDATE') AS auth_upd_validated,
--   has_column_privilege('authenticated', 'public.pixels_config', 'name', 'SELECT') AS auth_sel_name;
--
-- Resultado esperado:
--   anon_secrets = false
--   auth_secrets = false
--   auth_sel_tok = false
--   auth_sel_creds = false
--   auth_upd_validated = false
--   auth_sel_name = true
-- ---------------------------------------------------------------------------

-- =============================================================================
-- PLANO DE ROLLBACK (somente se necessário reverter 015):
--   GRANT SELECT, INSERT, UPDATE, DELETE ON public.pixels_config TO authenticated;
--   DROP INDEX IF EXISTS public.idx_tracking_ctx_config_token;
--   ALTER TABLE public.tracking_attribution_contexts
--     ADD CONSTRAINT tracking_attribution_contexts_context_token_key UNIQUE (context_token);
-- =============================================================================

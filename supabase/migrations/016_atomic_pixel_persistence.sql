-- =============================================================================
-- Migration 016: Persistência Atômica de Pixels e Proteção de connection_status
-- Correções finais pré-homologação (Auditoria Independente pós-2f9ceda)
--
-- Pré-requisitos: Migrations 013, 014 e 015 aplicadas.
-- NÃO restaura permissões inseguras de tokens para `anon`/`authenticated`.
--
-- Correções efetivas:
-- 1. Revoga INSERT/UPDATE direto do cliente (`authenticated`) também na coluna
--    `connection_status` de `pixels_config` (mantendo SELECT).
-- 2. Cria RPCs atômicas `SECURITY DEFINER` (executáveis SOMENTE por `service_role`):
--    - `public.rrbfy_create_pixel_atomic(...)`
--    - `public.rrbfy_update_pixel_atomic(...)`
--    Assim, configuração em `pixels_config` e credenciais em `pixel_secrets`
--    são gravadas (ou revertidas) na MESMA transação PostgreSQL, eliminando
--    cadastro parcial e erros 42501 após a migration 015.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Proteger `connection_status` contra alteração direta pelo cliente
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  ins_cols text[];
  upd_cols text[];
BEGIN
  REVOKE INSERT, UPDATE ON public.pixels_config FROM PUBLIC, anon, authenticated;

  SELECT array_agg(quote_ident(column_name) ORDER BY ordinal_position)
  INTO ins_cols
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'pixels_config'
    AND column_name NOT IN (
      'access_token',
      'pixel_credentials',
      'validated_pixel_ids',
      'connection_status',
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
      'connection_status',
      'last_validated_at',
      'last_activity_at'
    );

  IF upd_cols IS NOT NULL AND array_length(upd_cols, 1) > 0 THEN
    EXECUTE format('GRANT UPDATE (%s) ON public.pixels_config TO authenticated', array_to_string(upd_cols, ', '));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. RPC atômica: Criação de Pixel + Segredos na mesma transação
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rrbfy_create_pixel_atomic(
  p_user_id uuid,
  p_dashboard_id uuid,
  p_config jsonb,
  p_shared_token text,
  p_pixel_credentials jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ad_account_id uuid := NULLIF(p_config->>'ad_account_id', '')::uuid;
  v_row record;
  v_validated text[];
  v_domains text[];
BEGIN
  -- Defense-in-depth ownership verification inside the transaction
  IF NOT EXISTS (
    SELECT 1 FROM public.dashboards
    WHERE id = p_dashboard_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'dashboard_not_owned' USING ERRCODE = '42501';
  END IF;

  IF v_ad_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.ad_accounts
    WHERE id = v_ad_account_id AND user_id = p_user_id AND dashboard_id = p_dashboard_id
  ) THEN
    RAISE EXCEPTION 'ad_account_not_in_dashboard' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(array_agg(elem), '{}'::text[])
  INTO v_domains
  FROM jsonb_array_elements_text(COALESCE(p_config->'allowed_domains', '[]'::jsonb)) AS elem;

  SELECT COALESCE(array_agg(elem), '{}'::text[])
  INTO v_validated
  FROM jsonb_array_elements_text(COALESCE(p_config->'validated_pixel_ids', '[]'::jsonb)) AS elem;

  INSERT INTO public.pixels_config (
    user_id,
    dashboard_id,
    platform,
    name,
    pixel_id,
    nickname,
    product_name,
    test_event_code,
    delivery_method,
    domain_verified,
    allowed_domains,
    validated_pixel_ids,
    ad_account_id,
    connection_status,
    is_dedicated_test,
    lead_enabled,
    lead_rule_type,
    lead_rule_value,
    atc_enabled,
    atc_rule_type,
    atc_rule_value,
    ic_enabled,
    ic_rule_type,
    ic_button_text,
    purchase_send_mode,
    purchase_value_mode,
    status
  )
  VALUES (
    p_user_id,
    p_dashboard_id,
    'meta',
    p_config->>'name',
    p_config->>'pixel_id',
    NULLIF(p_config->>'nickname', ''),
    NULLIF(p_config->>'product_name', ''),
    NULL,
    COALESCE(p_config->>'delivery_method', 'both'),
    COALESCE((p_config->>'domain_verified')::boolean, false),
    v_domains,
    v_validated,
    v_ad_account_id,
    COALESCE(p_config->>'connection_status', 'registered'),
    COALESCE((p_config->>'is_dedicated_test')::boolean, false),
    COALESCE((p_config->>'lead_enabled')::boolean, false),
    COALESCE(p_config->>'lead_rule_type', 'form_submit'),
    NULLIF(p_config->>'lead_rule_value', ''),
    COALESCE((p_config->>'atc_enabled')::boolean, false),
    COALESCE(p_config->>'atc_rule_type', 'css_selector'),
    NULLIF(p_config->>'atc_rule_value', ''),
    COALESCE((p_config->>'ic_enabled')::boolean, true),
    COALESCE(p_config->>'ic_rule_type', 'contains_text'),
    COALESCE(p_config->>'ic_button_text', 'QUERO APROVEITAR'),
    COALESCE(p_config->>'purchase_send_mode', 'approved_only'),
    COALESCE(p_config->>'purchase_value_mode', 'sale_value'),
    COALESCE(p_config->>'status', 'active')
  )
  RETURNING id, name, pixel_id, platform, product_name, status INTO v_row;

  IF p_shared_token IS NOT NULL OR (p_pixel_credentials IS NOT NULL AND p_pixel_credentials <> '[]'::jsonb) THEN
    INSERT INTO public.pixel_secrets (
      pixel_config_id,
      user_id,
      shared_access_token,
      pixel_credentials,
      updated_at
    )
    VALUES (
      v_row.id,
      p_user_id,
      NULLIF(btrim(p_shared_token), ''),
      COALESCE(p_pixel_credentials, '[]'::jsonb),
      now()
    )
    ON CONFLICT (pixel_config_id) DO UPDATE SET
      shared_access_token = EXCLUDED.shared_access_token,
      pixel_credentials = EXCLUDED.pixel_credentials,
      updated_at = now();
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'pixel_id', v_row.pixel_id,
    'platform', v_row.platform,
    'product_name', v_row.product_name,
    'status', v_row.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rrbfy_create_pixel_atomic(uuid, uuid, jsonb, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rrbfy_create_pixel_atomic(uuid, uuid, jsonb, text, jsonb) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. RPC atômica: Atualização de Pixel + Segredos na mesma transação
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rrbfy_update_pixel_atomic(
  p_id uuid,
  p_user_id uuid,
  p_patch jsonb,
  p_update_secrets boolean DEFAULT false,
  p_shared_token text DEFAULT NULL,
  p_pixel_credentials jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dashboard_id uuid;
  v_ad_account_id uuid := NULLIF(p_patch->>'ad_account_id', '')::uuid;
  v_row record;
  v_validated text[];
  v_domains text[];
BEGIN
  SELECT dashboard_id INTO v_dashboard_id
  FROM public.pixels_config
  WHERE id = p_id AND user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'pixel_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_ad_account_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.ad_accounts
    WHERE id = v_ad_account_id AND user_id = p_user_id AND dashboard_id = v_dashboard_id
  ) THEN
    RAISE EXCEPTION 'ad_account_not_in_dashboard' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(array_agg(elem), '{}'::text[])
  INTO v_domains
  FROM jsonb_array_elements_text(COALESCE(p_patch->'allowed_domains', '[]'::jsonb)) AS elem;

  SELECT COALESCE(array_agg(elem), '{}'::text[])
  INTO v_validated
  FROM jsonb_array_elements_text(COALESCE(p_patch->'validated_pixel_ids', '[]'::jsonb)) AS elem;

  UPDATE public.pixels_config SET
    name = p_patch->>'name',
    pixel_id = p_patch->>'pixel_id',
    nickname = NULLIF(p_patch->>'nickname', ''),
    product_name = NULLIF(p_patch->>'product_name', ''),
    delivery_method = COALESCE(p_patch->>'delivery_method', delivery_method),
    domain_verified = COALESCE((p_patch->>'domain_verified')::boolean, domain_verified),
    allowed_domains = v_domains,
    validated_pixel_ids = v_validated,
    ad_account_id = v_ad_account_id,
    connection_status = COALESCE(p_patch->>'connection_status', connection_status),
    test_event_code = CASE
      WHEN COALESCE((p_patch->>'clear_test_event_code')::boolean, false) THEN NULL
      ELSE test_event_code
    END,
    lead_enabled = COALESCE((p_patch->>'lead_enabled')::boolean, lead_enabled),
    lead_rule_type = COALESCE(p_patch->>'lead_rule_type', lead_rule_type),
    lead_rule_value = NULLIF(p_patch->>'lead_rule_value', ''),
    atc_enabled = COALESCE((p_patch->>'atc_enabled')::boolean, atc_enabled),
    atc_rule_type = COALESCE(p_patch->>'atc_rule_type', atc_rule_type),
    atc_rule_value = NULLIF(p_patch->>'atc_rule_value', ''),
    ic_enabled = COALESCE((p_patch->>'ic_enabled')::boolean, ic_enabled),
    ic_rule_type = COALESCE(p_patch->>'ic_rule_type', ic_rule_type),
    ic_button_text = COALESCE(p_patch->>'ic_button_text', ic_button_text),
    purchase_send_mode = COALESCE(p_patch->>'purchase_send_mode', purchase_send_mode),
    purchase_value_mode = COALESCE(p_patch->>'purchase_value_mode', purchase_value_mode),
    status = COALESCE(p_patch->>'status', status)
  WHERE id = p_id AND user_id = p_user_id
  RETURNING id, name, pixel_id, platform, product_name, status INTO v_row;

  IF p_update_secrets THEN
    INSERT INTO public.pixel_secrets (
      pixel_config_id,
      user_id,
      shared_access_token,
      pixel_credentials,
      updated_at
    )
    VALUES (
      p_id,
      p_user_id,
      NULLIF(btrim(p_shared_token), ''),
      COALESCE(p_pixel_credentials, '[]'::jsonb),
      now()
    )
    ON CONFLICT (pixel_config_id) DO UPDATE SET
      shared_access_token = EXCLUDED.shared_access_token,
      pixel_credentials = EXCLUDED.pixel_credentials,
      updated_at = now();
  END IF;

  RETURN jsonb_build_object(
    'id', v_row.id,
    'name', v_row.name,
    'pixel_id', v_row.pixel_id,
    'platform', v_row.platform,
    'product_name', v_row.product_name,
    'status', v_row.status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rrbfy_update_pixel_atomic(uuid, uuid, jsonb, boolean, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rrbfy_update_pixel_atomic(uuid, uuid, jsonb, boolean, text, jsonb) TO service_role;

-- =============================================================================
-- PLANO DE ROLLBACK (somente se necessário reverter 016):
--   DROP FUNCTION IF EXISTS public.rrbfy_update_pixel_atomic(uuid, uuid, jsonb, boolean, text, jsonb);
--   DROP FUNCTION IF EXISTS public.rrbfy_create_pixel_atomic(uuid, uuid, jsonb, text, jsonb);
-- =============================================================================

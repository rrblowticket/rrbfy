import { summarizeDelivery, type DeliveryEvidence } from "@/lib/tracking/test-receipts";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  resolveHotmartBasicCandidates,
  verifyHotmartCredentialsLive,
} from "@/lib/webhooks/hotmart-sync";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { loadDashboardMetaHierarchy } from "@/lib/meta/accounts-hierarchy";
import { checkPixelConnection } from "@/lib/meta/pixel-connection";
import {
  loadPixelSecrets,
  loadPixelSecretsForConfigIds,
} from "@/lib/tracking/pixel-secrets";
import {
  computePixelConnectionStatus,
  validatePixelPayload,
} from "@/lib/tracking/pixel-validation";
import { resolvePixelDestinations } from "@/lib/tracking/universal-pixel";

function maskSecret(val: string | null | undefined): string | null {
  if (!val) return null;
  if (val.length <= 4) return "••••";
  return `••••••••${val.slice(-4)}`;
}

export async function GET(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const url = new URL(request.url);
  const requestedId = url.searchParams.get("dashboardId")?.trim() || null;
  const { activeDashboardId: dashboardId, isDefaultDashboard } = await resolveActiveDashboard(supabase, requestedId);
  if (!dashboardId || (requestedId && dashboardId !== requestedId)) return NextResponse.json({ ok: false, error: "Dashboard inválido." }, { status: 404 });

  let accQuery = supabase
    .from("ad_accounts")
    .select("id,platform,account_id,name,status,last_sync_at,profile_name,selected,dashboard_id,access_token")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  let whQuery = supabase
    .from("webhooks_config")
    .select("id,platform,name,secret_token,status,created_at,client_id,client_secret,hottok,dashboard_id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  let pxQuery = supabase
    .from("pixels_config")
    .select(
      "id,name,pixel_id,platform,product_name,status,test_event_code,delivery_method,domain_verified,dashboard_id,nickname,lead_enabled,atc_enabled,ic_enabled,ic_rule_type,ic_button_text,purchase_send_mode,purchase_value_mode,allowed_domains,validated_pixel_ids,ad_account_id,connection_status,is_dedicated_test,lead_rule_type,lead_rule_value,atc_rule_type,atc_rule_value,last_validated_at,last_activity_at",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (dashboardId) {
    accQuery = accQuery.eq("dashboard_id", dashboardId);
    whQuery = whQuery.eq("dashboard_id", dashboardId);
    pxQuery = pxQuery.eq("dashboard_id", dashboardId);
  }

  const [accountsRes, webhooksRes, initialPixelsRes, dashboardsRes] =
    await Promise.all([
      accQuery,
      whQuery,
      pxQuery,
      supabase
        .from("dashboards")
        .select("id,name,wizard_step,ad_platforms,strategies,scripts_installed,utms_confirmed,diagnostic_status")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true }),
    ]);

  let pixelsRes = initialPixelsRes;
  let schemaMigrationPending = false;
  if (
    pixelsRes.error &&
    (pixelsRes.error.code === "42703" || pixelsRes.error.code === "PGRST204")
  ) {
    schemaMigrationPending = true;
    let legacyPxQuery = supabase
      .from("pixels_config")
      .select(
        "id,name,pixel_id,platform,product_name,status,test_event_code,delivery_method,domain_verified,dashboard_id,nickname,lead_enabled,atc_enabled,ic_enabled,ic_rule_type,ic_button_text,purchase_send_mode,purchase_value_mode",
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (dashboardId) legacyPxQuery = legacyPxQuery.eq("dashboard_id", dashboardId);
    pixelsRes = (await legacyPxQuery) as typeof pixelsRes;
  }

  if (accountsRes.error || webhooksRes.error || pixelsRes.error) {
    return NextResponse.json({ ok: false, error: "Não foi possível carregar as integrações do dashboard." }, { status: 500 });
  }
  const accountsData = (accountsRes.data ?? []) as Record<string, unknown>[];
  const activeDashboardId = dashboardId;
  const metaHierarchy = await loadDashboardMetaHierarchy(
    supabase,
    activeDashboardId,
    isDefaultDashboard,
  );

  // Never send raw secrets (access_token, client_secret, hottok) to the client
  const otherAccounts = accountsData
    .filter((a) => String(a.platform) !== "meta")
    .map((a) => ({
      id: String(a.id),
      platform: String(a.platform),
      account_id: String(a.account_id),
      name: String(a.name),
      status: String(a.status),
      last_sync_at: (a.last_sync_at as string | null) ?? null,
      profile_name: (a.profile_name as string | null) ?? null,
      selected: Boolean(a.selected),
      dashboard_id: (a.dashboard_id as string | null) ?? null,
      has_token: Boolean(a.access_token),
      business_id: null as string | null,
      business_name: null as string | null,
    }));

  const metaAccountsEnriched = metaHierarchy.accounts.map((a) => ({
    id: a.id,
    platform: "meta",
    account_id: a.accountId,
    name: a.name,
    status: a.status,
    last_sync_at: a.lastSyncAt,
    profile_name: a.profileName,
    selected: a.selected,
    dashboard_id: a.dashboardId,
    has_token: Boolean(a.accessToken),
    business_id: a.businessId,
    business_name: a.businessName,
  }));

  const accounts = [...metaAccountsEnriched, ...otherAccounts];

  const webhooksData = (webhooksRes.data ?? []) as Record<string, unknown>[];

  const webhooks = webhooksData.map((w) => ({
    id: String(w.id),
    platform: String(w.platform),
    name: String(w.name),
    secret_token: String(w.secret_token),
    status: String(w.status),
    created_at: String(w.created_at),
    client_id: (w.client_id as string | null) ?? null,
    has_client_secret: Boolean(w.client_secret),
    client_secret_masked: maskSecret(w.client_secret as string | null | undefined),
    has_hottok: Boolean(w.hottok),
    hottok_masked: maskSecret(w.hottok as string | null | undefined),
    dashboard_id: (w.dashboard_id as string | null) ?? null,
  }));

  const pixelsData = (pixelsRes.data ?? []) as Record<string, unknown>[];
  const secretsMap = await loadPixelSecretsForConfigIds(
    pixelsData.map((p) => String(p.id)),
    user.id,
  );

  const evidenceByConfig = new Map<string, DeliveryEvidence[]>();
  if (isAdminConfigured && pixelsData.length) {
    const admin = createAdminClient();
    await Promise.all(pixelsData.filter(p => p.platform === "meta" && p.status === "active").map(async p => {
      const configId = String(p.id);
      const updatedAt = secretsMap.get(configId)?.updatedAt;
      if (!updatedAt) return;
      const { data, error } = await admin.from("pixel_event_logs")
        .select("pixel_id,channel,delivery_status,http_status,events_received,created_at")
        .eq("user_id",user.id).eq("dashboard_id",dashboardId).eq("pixel_config_id",configId)
        .eq("channel","server").in("delivery_status",["accepted","rejected"]).gte("created_at",updatedAt)
        .order("created_at",{ascending:false}).limit(100);
      if (!error) evidenceByConfig.set(configId,(data??[]) as DeliveryEvidence[]);
    }));
  }
  const pixels = pixelsData.map((p) => {
    const pid = String(p.id);
    const secretRec = secretsMap.get(pid);
    const allowedDomains = Array.isArray(p.allowed_domains)
      ? (p.allowed_domains as string[]).filter((d) => typeof d === "string" && d.trim())
      : [];
    const validatedPixelIds = Array.isArray(p.validated_pixel_ids)
      ? (p.validated_pixel_ids as string[]).filter((d) => typeof d === "string" && d.trim())
      : [];
    const hasSharedToken = Boolean(secretRec?.sharedAccessToken);
    const perPixelMeta = (secretRec?.pixelCredentials ?? []).map((entry) => ({
      pixel_id: entry.pixel_id,
      has_token: true,
      token_masked: maskSecret(entry.access_token),
    }));
    const hasToken = hasSharedToken || perPixelMeta.length > 0;
    const deliveryMethod = (p.delivery_method as string | undefined) ?? "both";
    const status = String(p.status);
    const rawConnStatus = String(p.connection_status ?? "");
    const connectionStatus =
      rawConnStatus ||
      (status !== "active"
        ? "inactive"
        : deliveryMethod !== "browser" && (!hasToken || allowedDomains.length === 0)
          ? "incomplete"
          : "registered");

    return {
      id: pid,
      name: String(p.name),
      pixel_id: String(p.pixel_id),
      platform: String(p.platform),
      product_name: (p.product_name as string | null) ?? null,
      status,
      has_access_token: hasToken,
      access_token_masked: maskSecret(secretRec?.sharedAccessToken),
      pixel_credentials_meta: perPixelMeta,
      validated_pixel_ids: validatedPixelIds,
      test_event_code: (p.test_event_code as string | null) ?? null,
      delivery_method: deliveryMethod,
      domain_verified: Boolean(p.domain_verified),
      dashboard_id: (p.dashboard_id as string | null) ?? null,
      nickname: (p.nickname as string | null) ?? null,
      lead_enabled: Boolean(p.lead_enabled),
      lead_rule_type: (p.lead_rule_type as string | undefined) ?? "form_submit",
      lead_rule_value: (p.lead_rule_value as string | null) ?? null,
      atc_enabled: Boolean(p.atc_enabled),
      atc_rule_type: (p.atc_rule_type as string | undefined) ?? "css_selector",
      atc_rule_value: (p.atc_rule_value as string | null) ?? null,
      ic_enabled: p.ic_enabled !== false,
      ic_rule_type: (p.ic_rule_type as string | undefined) ?? "contains_text",
      ic_button_text: (p.ic_button_text as string | undefined) ?? "QUERO APROVEITAR",
      purchase_send_mode: (p.purchase_send_mode as string | undefined) ?? "approved_only",
      purchase_value_mode: (p.purchase_value_mode as string | undefined) ?? "sale_value",
      allowed_domains: allowedDomains,
      ad_account_id: (p.ad_account_id as string | null) ?? null,
      connection_status: connectionStatus,
      capi_delivery: status === "active" && deliveryMethod !== "browser" && hasToken && evidenceByConfig.has(pid)
        ? summarizeDelivery(String(p.pixel_id).split(/[\s,;]+/).filter(id=>/^\d{5,32}$/.test(id)),evidenceByConfig.get(pid)??[],secretRec?.updatedAt)
        : null,
      is_dedicated_test: Boolean(p.is_dedicated_test),
      last_validated_at: (p.last_validated_at as string | null) ?? null,
      last_activity_at: (p.last_activity_at as string | null) ?? null,
    };
  });

  return NextResponse.json({
    ok: true,
    schemaMigrationPending,
    businesses: metaHierarchy.businesses,
    accounts,
    webhooks,
    pixels,
    dashboards: dashboardsRes.data ?? [],
    sharedHotmart: { connected: false },
  });
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const body = (await request.json()) as Record<string, unknown>;
  const action = String(body.action ?? "");

  if (action === "update_wizard") {
    const dashboardId = String(body.dashboard_id ?? "");
    if (!dashboardId) {
      return NextResponse.json({ ok: false, error: "Dashboard não informado." }, { status: 400 });
    }
    const patch: Record<string, unknown> = {};
    if (typeof body.wizard_step === "number") patch.wizard_step = body.wizard_step;
    if (Array.isArray(body.ad_platforms)) patch.ad_platforms = body.ad_platforms;
    if (Array.isArray(body.strategies)) patch.strategies = body.strategies;
    if (typeof body.scripts_installed === "boolean") patch.scripts_installed = body.scripts_installed;
    if (typeof body.utms_confirmed === "boolean") patch.utms_confirmed = body.utms_confirmed;
    if (typeof body.diagnostic_status === "string") patch.diagnostic_status = body.diagnostic_status;

    const { error } = await supabase
      .from("dashboards")
      .update(patch)
      .eq("id", dashboardId)
      .eq("user_id", user.id);

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "create_ad_account") {
    const accountId = String(body.account_id ?? "").trim().replace(/^act_/, "");
    const name = String(body.name ?? "").trim();
    const accessToken = String(body.access_token ?? "").trim();
    const profileName = String(body.profile_name ?? "").trim() || null;
    const dashboardId = body.dashboard_id ? String(body.dashboard_id) : null;

    if (!accountId || !name) {
      return NextResponse.json({ ok: false, error: "Informe o ID e o nome da conta." }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("ad_accounts")
      .upsert(
        {
          user_id: user.id,
          platform: "meta",
          account_id: accountId,
          name,
          access_token: accessToken || null,
          profile_name: profileName,
          dashboard_id: dashboardId,
          selected: false,
          status: "active",
        },
        { onConflict: "user_id,platform,account_id" },
      )
      .select("id,name,account_id")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, account: data });
  }

  if (action === "select_ad_account") {
    const id = String(body.id ?? "").trim();
    const dashboardId = String(body.dashboard_id ?? "").trim();
    if (!id || !dashboardId) {
      return NextResponse.json({ ok: false, error: "Informe o dashboard e a conta de anúncios." }, { status: 400 });
    }

    const { data: selected, error } = await supabase.rpc("select_dashboard_meta_account", {
      p_dashboard_id: dashboardId,
      p_account_id: id,
    });
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    if (!selected) {
      return NextResponse.json({ ok: false, error: "Conta Meta indisponível neste dashboard." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  }

  if (action === "create_webhook") {
    const platform = String(body.platform ?? "hotmart").toLowerCase();
    const name = String(body.name ?? "").trim();
    const rawBasicToken = String(body.basic_token ?? "").trim();
    let clientId = String(body.client_id ?? "").trim() || null;
    let clientSecret = String(body.client_secret ?? "").trim() || null;
    const hottok = String(body.hottok ?? "").trim() || null;
    const dashboardId = body.dashboard_id ? String(body.dashboard_id) : null;

    if (!name) {
      return NextResponse.json({ ok: false, error: "Informe o nome do webhook." }, { status: 400 });
    }
    if (platform === "hotmart" && !hottok) {
      return NextResponse.json(
        { ok: false, error: "Para Hotmart, informe ao menos o Hottok de verificação do webhook." },
        { status: 400 },
      );
    }

    if (platform === "hotmart" && (rawBasicToken || clientId || clientSecret)) {
      const cands = resolveHotmartBasicCandidates(
        clientId ?? "",
        rawBasicToken || (clientSecret ?? ""),
        hottok,
      );
      const parsed = cands.find(
        (c) =>
          c.source === "secret_as_basic" ||
          c.source === "id_as_basic" ||
          c.source === "hottok_as_basic",
      );
      if (parsed) {
        clientId = parsed.clientId;
        clientSecret = parsed.clientSecret;
      }
    }

    const secretToken = `wh_${crypto.randomUUID().replace(/-/g, "")}`;
    const { data, error } = await supabase
      .from("webhooks_config")
      .insert({
        user_id: user.id,
        platform,
        name,
        secret_token: secretToken,
        client_id: clientId,
        client_secret: clientSecret,
        hottok,
        dashboard_id: dashboardId,
        status: "active",
      })
      .select("id,platform,name,secret_token,status,created_at,client_id")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, webhook: data });
  }

  if (action === "update_webhook") {
    const id = String(body.id ?? "").trim();
    const name = String(body.name ?? "").trim();
    const clearApiCredentials = Boolean(body.clear_api_credentials);
    const verifyHotmart = Boolean(body.verify_hotmart);
    const rawBasicToken = String(body.basic_token ?? "").trim();
    let clientId = String(body.client_id ?? "").trim();
    let clientSecret = String(body.client_secret ?? "").trim();
    const hottok = String(body.hottok ?? "").trim();

    if (!id) {
      return NextResponse.json(
        { ok: false, error: "ID do webhook não informado." },
        { status: 400 },
      );
    }

    const patch: Record<string, unknown> = {};
    if (name) patch.name = name;
    if (hottok) patch.hottok = hottok;

    if (clearApiCredentials) {
      patch.client_id = null;
      patch.client_secret = null;
    } else {
      if (rawBasicToken) {
        const parsed = resolveHotmartBasicCandidates("", rawBasicToken).find(
          (c) => c.source === "secret_as_basic",
        );
        if (!parsed) {
          return NextResponse.json(
            { ok: false, error: "Token Basic inválido. Cole exatamente o código Basic completo gerado na Hotmart." },
            { status: 400 },
          );
        }
        clientId = parsed.clientId;
        clientSecret = parsed.clientSecret;
      } else if (clientId || clientSecret) {
        const parsed = resolveHotmartBasicCandidates(clientId, clientSecret).find(
          (c) => c.source === "secret_as_basic" || c.source === "id_as_basic",
        );
        if (parsed) {
          clientId = parsed.clientId;
          clientSecret = parsed.clientSecret;
        }
      }

      if (verifyHotmart) {
        const { data: existingRow } = await supabase
          .from("webhooks_config")
          .select("client_id,client_secret,hottok")
          .eq("id", id)
          .eq("user_id", user.id)
          .maybeSingle();

        const effId = clientId || String(existingRow?.client_id ?? "").trim();
        const effSecret = clientSecret || String(existingRow?.client_secret ?? "").trim();
        const effHottok = hottok || (existingRow?.hottok ? String(existingRow.hottok) : null);

        const live = await verifyHotmartCredentialsLive(effId, effSecret, effHottok);
        if (!live.ok) {
          return NextResponse.json(
            { ok: false, error: live.messagePtBr },
            { status: 400 },
          );
        }
        if (live.resolvedClientId) clientId = live.resolvedClientId;
        if (live.resolvedClientSecret) clientSecret = live.resolvedClientSecret;
      }

      if (clientId) patch.client_id = clientId;
      if (clientSecret) patch.client_secret = clientSecret;
    }

    if (Object.keys(patch).length === 0) {
      return NextResponse.json(
        { ok: false, error: "Preencha ao menos um campo para atualizar." },
        { status: 400 },
      );
    }

    const { data, error } = await supabase
      .from("webhooks_config")
      .update(patch)
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id,platform,name,secret_token,status,created_at,client_id")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, webhook: data });
  }

  if (action === "create_pixel") {
    const validated = validatePixelPayload(body, { isUpdate: false });
    if (!validated.ok) {
      return NextResponse.json({ ok: false, error: validated.error }, { status: 400 });
    }
    const v = validated.value;

    // Verify dashboard ownership
    const { data: dash, error: dashErr } = await supabase
      .from("dashboards")
      .select("id")
      .eq("id", v.dashboardId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (dashErr) return NextResponse.json({ ok: false, error: "Falha ao verificar o dashboard." }, { status: 500 });
    if (!dash) return NextResponse.json({ ok: false, error: "Dashboard não encontrado." }, { status: 404 });

    // Verify optional ad account ownership & dashboard coherence
    if (v.adAccountId) {
      const { data: acc } = await supabase
        .from("ad_accounts")
        .select("id")
        .eq("id", v.adAccountId)
        .eq("user_id", user.id)
        .eq("dashboard_id", v.dashboardId)
        .maybeSingle();
      if (!acc) {
        return NextResponse.json(
          { ok: false, error: "A conta de anúncios selecionada não pertence a este dashboard." },
          { status: 400 },
        );
      }
    }

    const createDestinations = resolvePixelDestinations({
      pixel_id: v.pixelIdString,
      access_token: v.accessToken,
      pixel_credentials: v.pixelCredentials,
      validated_pixel_ids: v.pixelIds,
    });
    const validatedPixelIds: string[] = [];
    let tokenCheck: "ok" | "auth_rejected" | "inconclusive" | "unavailable" | "not_checked" = "not_checked";
    if (v.deliveryMethod !== "browser" && createDestinations.some((d) => Boolean(d.accessToken))) {
      const checks = await Promise.all(
        createDestinations.map((d) => checkPixelConnection(d.pixelId, d.accessToken)),
      );
      checks.forEach((c) => {
        if (c.status === "readable") validatedPixelIds.push(c.pixelId);
      });
      if (checks.some((c) => c.status === "auth_rejected")) tokenCheck = "auth_rejected";
      else if (checks.every((c) => c.status === "readable")) tokenCheck = "ok";
      else if (checks.some((c) => c.status === "access_unconfirmed")) tokenCheck = "inconclusive";
      else tokenCheck = "unavailable";
    }

    const connectionStatus = computePixelConnectionStatus({
      status: v.status,
      deliveryMethod: v.deliveryMethod,
      hasToken: createDestinations.some((d) => Boolean(d.accessToken)),
      allowedDomains: v.allowedDomains,
      atcEnabled: v.atcEnabled,
      atcRuleType: v.atcRuleType,
      atcRuleValue: v.atcRuleValue,
      tokenCheck,
    });

    if (!isAdminConfigured) {
      return NextResponse.json(
        { ok: false, error: "Servidor administrativo indisponível para salvar credenciais com segurança." },
        { status: 503 },
      );
    }

    const admin = createAdminClient();
    const atomicConfig = {
      name: v.name,
      pixel_id: v.pixelIdString,
      nickname: v.nickname,
      product_name: v.productName,
      delivery_method: v.deliveryMethod,
      domain_verified: v.allowedDomains.length > 0,
      allowed_domains: v.allowedDomains,
      validated_pixel_ids: validatedPixelIds,
      ad_account_id: v.adAccountId,
      connection_status: connectionStatus,
      is_dedicated_test: Boolean(v.isDedicatedTest),
      lead_enabled: v.leadEnabled,
      lead_rule_type: v.leadRuleType,
      lead_rule_value: v.leadRuleValue,
      atc_enabled: v.atcEnabled,
      atc_rule_type: v.atcRuleType,
      atc_rule_value: v.atcRuleValue,
      ic_enabled: v.icEnabled,
      ic_rule_type: v.icRuleType,
      ic_button_text: v.icButtonText,
      purchase_send_mode: v.purchaseSendMode,
      purchase_value_mode: v.purchaseValueMode,
      status: v.status,
    };

    const { data, error } = await admin.rpc("rrbfy_create_pixel_atomic", {
      p_user_id: user.id,
      p_dashboard_id: v.dashboardId,
      p_config: atomicConfig,
      p_shared_token: v.accessToken,
      p_pixel_credentials: v.pixelCredentials,
    });

    if (error) {
      console.warn("[rrbfy integrations] create_pixel_atomic failed", error.code);
      return NextResponse.json(
        {
          ok: false,
          error:
            error.code === "PGRST202" || error.code === "42883"
              ? "Migration 016 pendente: função atômica de criação de Pixel não encontrada."
              : "Não foi possível criar o Pixel e salvar suas credenciais de forma atômica.",
          code: error.code ?? "create_failed",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      pixel: data,
      connection_status: connectionStatus,
      validated_pixel_ids: validatedPixelIds,
      token_check: tokenCheck,
      secrets_saved: Boolean(v.accessToken) || v.pixelCredentials.length > 0,
      schemaMigrationPending: false,
    });
  }

  if (action === "update_pixel") {
    const id = String(body.id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ ok: false, error: "ID do registro de Pixel inválido." }, { status: 400 });
    }

    const validated = validatePixelPayload(body, { isUpdate: true });
    if (!validated.ok) {
      return NextResponse.json({ ok: false, error: validated.error }, { status: 400 });
    }
    const v = validated.value;

    const { data: existingRow, error: exErr } = await supabase
      .from("pixels_config")
      .select("id,dashboard_id,status")
      .eq("id", id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (exErr) return NextResponse.json({ ok: false, error: "Falha ao verificar o Pixel." }, { status: 500 });
    if (!existingRow) return NextResponse.json({ ok: false, error: "Pixel não encontrado." }, { status: 404 });

    const effectiveDashboardId = String(existingRow.dashboard_id ?? v.dashboardId ?? "").trim();
    if (v.dashboardId && existingRow.dashboard_id && v.dashboardId !== existingRow.dashboard_id) {
      return NextResponse.json(
        { ok: false, error: "Não é permitido transferir um Pixel entre dashboards por esta rota." },
        { status: 403 },
      );
    }

    if (v.adAccountId && effectiveDashboardId) {
      const { data: acc } = await supabase
        .from("ad_accounts")
        .select("id")
        .eq("id", v.adAccountId)
        .eq("user_id", user.id)
        .eq("dashboard_id", effectiveDashboardId)
        .maybeSingle();
      if (!acc) {
        return NextResponse.json(
          { ok: false, error: "A conta de anúncios selecionada não pertence a este dashboard." },
          { status: 400 },
        );
      }
    }

    const existingSecrets = await loadPixelSecrets(id, user.id);
    const clearSharedToken = Boolean(body.clear_access_token);
    const removeCredIds = new Set(
      Array.isArray(body.remove_pixel_credential_ids)
        ? body.remove_pixel_credential_ids.map((x) => String(x).trim())
        : [],
    );

    const effectiveSharedToken = clearSharedToken
      ? null
      : v.hasAccessTokenInput
        ? v.accessToken
        : existingSecrets.sharedAccessToken;

    // Merge new per-pixel credentials with existing ones for pixels still in this config (honoring explicit revocations)
    const allowedSet = new Set(v.pixelIds);
    const mergedCredsMap = new Map<string, string>();
    for (const old of existingSecrets.pixelCredentials) {
      if (allowedSet.has(old.pixel_id) && !removeCredIds.has(old.pixel_id)) {
        mergedCredsMap.set(old.pixel_id, old.access_token);
      }
    }
    for (const next of v.pixelCredentials) {
      if (allowedSet.has(next.pixel_id)) mergedCredsMap.set(next.pixel_id, next.access_token);
    }
    const mergedCreds = Array.from(mergedCredsMap.entries()).map(
      ([pixel_id, access_token]) => ({ pixel_id, access_token }),
    );

    const updateDestinations = resolvePixelDestinations({
      pixel_id: v.pixelIdString,
      access_token: effectiveSharedToken,
      pixel_credentials: mergedCreds,
      validated_pixel_ids: v.pixelIds,
    });
    const validatedPixelIds: string[] = [];
    let tokenCheck: "ok" | "auth_rejected" | "inconclusive" | "unavailable" | "not_checked" = "not_checked";
    if (
      v.status === "active" &&
      v.deliveryMethod !== "browser" &&
      updateDestinations.some((d) => Boolean(d.accessToken))
    ) {
      const checks = await Promise.all(
        updateDestinations.map((d) => checkPixelConnection(d.pixelId, d.accessToken)),
      );
      checks.forEach((c) => {
        if (c.status === "readable") validatedPixelIds.push(c.pixelId);
      });
      if (checks.some((c) => c.status === "auth_rejected")) tokenCheck = "auth_rejected";
      else if (checks.every((c) => c.status === "readable")) tokenCheck = "ok";
      else if (checks.some((c) => c.status === "access_unconfirmed")) tokenCheck = "inconclusive";
      else tokenCheck = "unavailable";
    }

    const connectionStatus = computePixelConnectionStatus({
      status: v.status,
      deliveryMethod: v.deliveryMethod,
      hasToken: updateDestinations.some((d) => Boolean(d.accessToken)),
      allowedDomains: v.allowedDomains,
      atcEnabled: v.atcEnabled,
      atcRuleType: v.atcRuleType,
      atcRuleValue: v.atcRuleValue,
      tokenCheck,
    });

    if (!isAdminConfigured) {
      return NextResponse.json(
        { ok: false, error: "Servidor administrativo indisponível para salvar credenciais com segurança." },
        { status: 503 },
      );
    }

    const secretChanged =
      v.hasAccessTokenInput ||
      clearSharedToken ||
      v.pixelCredentials.length > 0 ||
      removeCredIds.size > 0;

    const admin = createAdminClient();
    const atomicPatch = {
      name: v.name,
      pixel_id: v.pixelIdString,
      nickname: v.nickname,
      product_name: v.productName,
      delivery_method: v.deliveryMethod,
      domain_verified: v.allowedDomains.length > 0,
      allowed_domains: v.allowedDomains,
      validated_pixel_ids: validatedPixelIds,
      ad_account_id: v.adAccountId,
      connection_status: connectionStatus,
      clear_test_event_code: v.clearTestEventCode,
      lead_enabled: v.leadEnabled,
      lead_rule_type: v.leadRuleType,
      lead_rule_value: v.leadRuleValue,
      atc_enabled: v.atcEnabled,
      atc_rule_type: v.atcRuleType,
      atc_rule_value: v.atcRuleValue,
      ic_enabled: v.icEnabled,
      ic_rule_type: v.icRuleType,
      ic_button_text: v.icButtonText,
      purchase_send_mode: v.purchaseSendMode,
      purchase_value_mode: v.purchaseValueMode,
      status: v.status,
    };

    const { data, error } = await admin.rpc("rrbfy_update_pixel_atomic", {
      p_id: id,
      p_user_id: user.id,
      p_patch: atomicPatch,
      p_update_secrets: secretChanged,
      p_shared_token: effectiveSharedToken,
      p_pixel_credentials: mergedCreds,
    });

    if (error) {
      console.warn("[rrbfy integrations] update_pixel_atomic failed", error.code);
      return NextResponse.json(
        {
          ok: false,
          error:
            error.code === "PGRST202" || error.code === "42883"
              ? "Migration 016 pendente: função atômica de atualização de Pixel não encontrada."
              : "Não foi possível atualizar o Pixel e suas credenciais de forma atômica.",
          code: error.code ?? "update_failed",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      pixel: data,
      connection_status: connectionStatus,
      validated_pixel_ids: validatedPixelIds,
      token_check: tokenCheck,
      secrets_saved: secretChanged,
      schemaMigrationPending: false,
    });
  }

  if (action === "set_dedicated_test") {
    const id = String(body.id ?? "").trim();
    const dashboardId = String(body.dashboard_id ?? "").trim();
    const isDedicatedTest = body.is_dedicated_test;
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dashboardId) ||
      typeof isDedicatedTest !== "boolean" ||
      body.confirm !== true
    ) {
      return NextResponse.json(
        { ok: false, error: "Informe id, dashboard_id, is_dedicated_test e confirme a alteração." },
        { status: 400 },
      );
    }

    const { data, error } = await supabase
      .from("pixels_config")
      .update({ is_dedicated_test: isDedicatedTest })
      .eq("id", id)
      .eq("dashboard_id", dashboardId)
      .eq("user_id", user.id)
      .select("id,is_dedicated_test")
      .single();

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, pixel: data });
  }

  return NextResponse.json({ ok: false, error: "Ação inválida." }, { status: 400 });
}

export async function DELETE(request: Request) {
  if (!isSupabaseConfigured) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 400 });
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });

  const url = new URL(request.url);
  const type = url.searchParams.get("type");
  const id = url.searchParams.get("id");
  const dashboardId = url.searchParams.get("dashboardId")?.trim() || null;

  if (type === "dashboard_meta_accounts") {
    if (!dashboardId) {
      return NextResponse.json(
        { ok: false, error: "Dashboard não informado." },
        { status: 400 },
      );
    }
    const { error } = await supabase
      .from("ad_accounts")
      .delete()
      .eq("user_id", user.id)
      .eq("platform", "meta")
      .eq("dashboard_id", dashboardId);
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  if (!type || !id) {
    return NextResponse.json({ ok: false, error: "Parâmetros inválidos." }, { status: 400 });
  }

  const table =
    type === "webhook"
      ? "webhooks_config"
      : type === "pixel"
        ? "pixels_config"
        : type === "account"
          ? "ad_accounts"
          : null;

  if (!table) return NextResponse.json({ ok: false, error: "Tipo inválido." }, { status: 400 });

  const { error } = await supabase.from(table).delete().eq("id", id).eq("user_id", user.id);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

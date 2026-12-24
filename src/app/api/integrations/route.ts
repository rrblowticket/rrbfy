import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  resolveHotmartBasicCandidates,
  verifyHotmartCredentialsLive,
} from "@/lib/webhooks/hotmart-sync";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { loadDashboardMetaHierarchy } from "@/lib/meta/accounts-hierarchy";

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
  const dashboardId = url.searchParams.get("dashboardId")?.trim() || null;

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
      "id,name,pixel_id,platform,product_name,status,access_token,test_event_code,delivery_method,domain_verified,dashboard_id,nickname,lead_enabled,atc_enabled,ic_enabled,ic_rule_type,ic_button_text,purchase_send_mode,purchase_value_mode",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (dashboardId) {
    accQuery = accQuery.eq("dashboard_id", dashboardId);
    whQuery = whQuery.eq("dashboard_id", dashboardId);
    pxQuery = pxQuery.eq("dashboard_id", dashboardId);
  }

  const sharedHotmartQuery = supabase
    .from("webhooks_config")
    .select("id,name,secret_token,client_id,client_secret,hottok,status")
    .eq("user_id", user.id)
    .eq("platform", "hotmart")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(5);

  const [accountsRes, webhooksRes, pixelsRes, dashboardsRes, sharedHotmartRes] =
    await Promise.all([
      accQuery,
      whQuery,
      pxQuery,
      supabase
        .from("dashboards")
        .select("id,name,wizard_step,ad_platforms,strategies,scripts_installed,utms_confirmed,diagnostic_status")
        .eq("user_id", user.id)
        .order("created_at", { ascending: true }),
      sharedHotmartQuery,
    ]);

  let accountsData: Record<string, unknown>[] = [];
  if (accountsRes.error) {
    const fallbackAcc = await supabase
      .from("ad_accounts")
      .select("id,platform,account_id,name,status,last_sync_at,access_token")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    accountsData = (fallbackAcc.data ?? []) as Record<string, unknown>[];
  } else {
    accountsData = (accountsRes.data ?? []) as Record<string, unknown>[];
  }

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(
    supabase,
    dashboardId,
  );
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

  let webhooksData: Record<string, unknown>[] = [];
  if (webhooksRes.error) {
    const fallbackWh = await supabase
      .from("webhooks_config")
      .select("id,platform,name,secret_token,status,created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    webhooksData = (fallbackWh.data ?? []) as Record<string, unknown>[];
  } else {
    webhooksData = (webhooksRes.data ?? []) as Record<string, unknown>[];
  }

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

  let pixelsData: Record<string, unknown>[] = [];
  if (pixelsRes.error) {
    let fallbackPxQuery = supabase
      .from("pixels_config")
      .select("id,name,pixel_id,platform,product_name,status,access_token,test_event_code,dashboard_id")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (dashboardId) {
      fallbackPxQuery = fallbackPxQuery.eq("dashboard_id", dashboardId);
    }
    const fallbackPx = await fallbackPxQuery;
    if (fallbackPx.error) {
      const basePx = await supabase
        .from("pixels_config")
        .select("id,name,pixel_id,platform,product_name,status,access_token,test_event_code")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false });
      pixelsData = (basePx.data ?? []) as Record<string, unknown>[];
    } else {
      pixelsData = (fallbackPx.data ?? []) as Record<string, unknown>[];
    }
  } else {
    pixelsData = (pixelsRes.data ?? []) as Record<string, unknown>[];
  }

  const pixels = pixelsData.map((p) => ({
    id: String(p.id),
    name: String(p.name),
    pixel_id: String(p.pixel_id),
    platform: String(p.platform),
    product_name: (p.product_name as string | null) ?? null,
    status: String(p.status),
    has_access_token: Boolean(p.access_token),
    access_token_masked: maskSecret(p.access_token as string | null | undefined),
    test_event_code: (p.test_event_code as string | null) ?? null,
    delivery_method: (p.delivery_method as string | undefined) ?? "both",
    domain_verified: Boolean(p.domain_verified),
    dashboard_id: (p.dashboard_id as string | null) ?? null,
    nickname: (p.nickname as string | null) ?? null,
    lead_enabled: Boolean(p.lead_enabled),
    atc_enabled: Boolean(p.atc_enabled),
    ic_enabled: p.ic_enabled !== false,
    ic_rule_type: (p.ic_rule_type as string | undefined) ?? "contains_text",
    ic_button_text: (p.ic_button_text as string | undefined) ?? "QUERO APROVEITAR",
    purchase_send_mode: (p.purchase_send_mode as string | undefined) ?? "approved_only",
    purchase_value_mode: (p.purchase_value_mode as string | undefined) ?? "sale_value",
  }));

  const sharedHotmartRows = (sharedHotmartRes.data ?? []) as {
    id: string;
    name: string;
    secret_token: string;
    client_id?: string | null;
    client_secret?: string | null;
    hottok?: string | null;
  }[];
  const preferredHotmart =
    sharedHotmartRows.find((w) => w.client_id && w.client_secret) ??
    sharedHotmartRows[0] ??
    null;

  return NextResponse.json({
    ok: true,
    businesses: metaHierarchy.businesses,
    accounts,
    webhooks,
    pixels,
    dashboards: dashboardsRes.data ?? [],
    sharedHotmart: {
      connected: Boolean(preferredHotmart),
      id: preferredHotmart ? String(preferredHotmart.id) : null,
      hasApiCredentials: Boolean(
        preferredHotmart?.client_id && preferredHotmart?.client_secret,
      ),
      name: preferredHotmart ? String(preferredHotmart.name) : null,
      client_id: preferredHotmart?.client_id ? String(preferredHotmart.client_id) : null,
      has_client_secret: Boolean(preferredHotmart?.client_secret),
      has_hottok: Boolean(preferredHotmart?.hottok),
      secret_token: preferredHotmart ? String(preferredHotmart.secret_token) : null,
    },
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
    const name = String(body.name ?? "").trim();
    const pixelId = String(body.pixel_id ?? "").trim();
    const accessToken = String(body.access_token ?? "").trim() || null;
    const nickname = String(body.nickname ?? "").trim() || null;
    const productName = String(body.product_name ?? "").trim() || null;
    const testEventCode = String(body.test_event_code ?? "").trim() || null;
    const deliveryMethod = String(body.delivery_method ?? "both");
    const domainVerified = Boolean(body.domain_verified);
    const dashboardId = body.dashboard_id ? String(body.dashboard_id) : null;

    if (!name || !pixelId) {
      return NextResponse.json({ ok: false, error: "Informe o nome e o ID do Pixel Meta." }, { status: 400 });
    }

    const fullPayload = {
      user_id: user.id,
      platform: "meta",
      name,
      pixel_id: pixelId,
      access_token: accessToken,
      nickname,
      product_name: productName,
      test_event_code: testEventCode,
      delivery_method: deliveryMethod,
      domain_verified: domainVerified,
      dashboard_id: dashboardId,
      lead_enabled: Boolean(body.lead_enabled),
      atc_enabled: Boolean(body.atc_enabled),
      ic_enabled: body.ic_enabled !== false,
      ic_rule_type: String(body.ic_rule_type ?? "contains_text"),
      ic_button_text: String(body.ic_button_text ?? "QUERO APROVEITAR"),
      purchase_send_mode: String(body.purchase_send_mode ?? "approved_only"),
      purchase_value_mode: String(body.purchase_value_mode ?? "sale_value"),
      status: "active",
    };

    let { data, error } = await supabase
      .from("pixels_config")
      .insert(fullPayload)
      .select("id,name,pixel_id,platform,product_name,status")
      .single();

    if (error) {
      // Fallback if migration 004 columns are not applied yet — keep dashboard_id!
      const withDash = await supabase
        .from("pixels_config")
        .insert({
          user_id: user.id,
          platform: "meta",
          name,
          pixel_id: pixelId,
          access_token: accessToken,
          product_name: productName,
          test_event_code: testEventCode,
          dashboard_id: dashboardId,
          status: "active",
        })
        .select("id,name,pixel_id,platform,product_name,status")
        .single();

      if (!withDash.error) {
        data = withDash.data;
        error = null;
      } else {
        // Last-resort fallback if migration 003 (dashboard_id) is also not applied yet
        const baseRes = await supabase
          .from("pixels_config")
          .insert({
            user_id: user.id,
            platform: "meta",
            name,
            pixel_id: pixelId,
            access_token: accessToken,
            product_name: productName,
            test_event_code: testEventCode,
            status: "active",
          })
          .select("id,name,pixel_id,platform,product_name,status")
          .single();
        data = baseRes.data;
        error = baseRes.error;
      }
    }

    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, pixel: data });
  }

  if (action === "update_pixel") {
    const id = String(body.id ?? "").trim();
    const name = String(body.name ?? "").trim();
    const pixelId = String(body.pixel_id ?? "").trim();
    const accessToken = String(body.access_token ?? "").trim();
    const nickname = String(body.nickname ?? "").trim() || null;
    const productName = String(body.product_name ?? "").trim() || null;
    const deliveryMethod = String(body.delivery_method ?? "both");
    const hasTestCodeKey = Object.prototype.hasOwnProperty.call(
      body,
      "test_event_code",
    );
    const testEventCode = String(body.test_event_code ?? "").trim() || null;

    if (!id || !name || !pixelId) {
      return NextResponse.json(
        { ok: false, error: "Informe o ID do registro, nome e ID do Pixel Meta." },
        { status: 400 },
      );
    }

    const fullPatch: Record<string, unknown> = {
      name,
      pixel_id: pixelId,
      nickname,
      product_name: productName,
      delivery_method: deliveryMethod,
      lead_enabled: Boolean(body.lead_enabled),
      atc_enabled: Boolean(body.atc_enabled),
      ic_enabled: body.ic_enabled !== false,
      ic_rule_type: String(body.ic_rule_type ?? "contains_text"),
      ic_button_text: String(body.ic_button_text ?? "QUERO APROVEITAR"),
      purchase_send_mode: String(body.purchase_send_mode ?? "approved_only"),
      purchase_value_mode: String(body.purchase_value_mode ?? "sale_value"),
    };
    if (hasTestCodeKey) {
      fullPatch.test_event_code = testEventCode;
    }
    if (accessToken) {
      fullPatch.access_token = accessToken;
    }

    let { data, error } = await supabase
      .from("pixels_config")
      .update(fullPatch)
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id,name,pixel_id,platform,product_name,status")
      .single();

    if (error) {
      const minimalPatch: Record<string, unknown> = {
        name,
        pixel_id: pixelId,
        product_name: productName,
      };
      if (hasTestCodeKey) {
        minimalPatch.test_event_code = testEventCode;
      }
      if (accessToken) {
        minimalPatch.access_token = accessToken;
      }
      const fallback = await supabase
        .from("pixels_config")
        .update(minimalPatch)
        .eq("id", id)
        .eq("user_id", user.id)
        .select("id,name,pixel_id,platform,product_name,status")
        .single();
      data = fallback.data;
      error = fallback.error;
    }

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

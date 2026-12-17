import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  loadDashboardAdAccounts,
  resolveActiveDashboard,
} from "@/lib/data/active-dashboard";
import {
  loadOrderRoutingContext,
  orderBelongsToDashboard,
} from "@/lib/data/order-routing";
import { probeHotmartIntegrationHealth } from "@/lib/webhooks/hotmart-sync";
import { extractTestShortId } from "@/lib/tracking/sck";
import { evaluateDiagnosticReport } from "@/lib/diagnostico/engine";
import { DEFAULT_FINANCIAL_PROFILE, normalizeProfile } from "@/lib/diagnostico/profiles";
import type {
  AttributionViewMode,
  DiagnosticBenchmarks,
  DiagnosticExperienceMode,
  DiagnosticExperimentRow,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  DiagnosticReport,
  DiagnosticSufficiency,
  DiagnosticTelemetryRow,
  HotmartChannelHealthSummary,
  PeriodPreset,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";

const SAO_PAULO_TZ = "America/Sao_Paulo";
const GRAPH_VERSION = "v21.0";

const REACH_CACHE = new Map<string, { value: number | null; expiresAt: number }>();

export type DiagnosticoFilters = {
  preset: PeriodPreset;
  from: string;
  to: string;
  conta: string;
  view: AttributionViewMode;
  mode: DiagnosticExperienceMode;
  perfil: string;
};

export type DiagnosticoPayload = {
  report: DiagnosticReport;
  filters: DiagnosticoFilters;
  accounts: {
    id: string;
    name: string;
    accountId: string;
    lastSyncAt: string | null;
  }[];
  experiments: DiagnosticExperimentRow[];
  savedProfiles: ProductFinancialProfileInput[];
  migration008Applied: boolean;
  telemetryTokenId: string | null;
  isDefaultDashboard: boolean;
  activeHotmartWebhook: {
    id: string;
    name: string;
    clientId: string | null;
  } | null;
};

function isSyntheticFunnelTestOrder(o: {
  utm_campaign: string | null;
  utm_term: string | null;
  sck: string | null;
  xcod: string | null;
}): boolean {
  if (extractTestShortId(o.utm_term, o.sck, o.xcod)) return true;
  return [o.utm_campaign, o.sck, o.xcod].some((v) =>
    (v ?? "").includes("CampanhaTesteUtms"),
  );
}

function formatDateInTZ(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: SAO_PAULO_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function isMissingColumnError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* does not exist|schema cache/i.test(err.message ?? "");
}

function isMissingTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42P01" || err.code === "PGRST205") return true;
  return /does not exist|schema cache/i.test(err.message ?? "");
}

export function resolveDiagnosticoFilters(
  raw: Record<string, string | string[] | undefined>,
): DiagnosticoFilters {
  const pick = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };

  const today = formatDateInTZ(new Date());
  const rawPreset = pick("preset") ?? "last_7_delivery_days";
  const allowedPresets: PeriodPreset[] = [
    "last_3_delivery_days",
    "last_7_delivery_days",
    "last_30d",
    "since_test_start",
    "last_active_period",
    "custom",
  ];
  const preset: PeriodPreset = allowedPresets.includes(rawPreset as PeriodPreset)
    ? (rawPreset as PeriodPreset)
    : "last_7_delivery_days";

  const rawFrom = pick("from");
  const rawTo = pick("to");
  const from =
    rawFrom && /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : addDays(today, -6);
  const to =
    rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : today;

  const rawView = pick("view") ?? "exact_utm";
  const allowedViews: AttributionViewMode[] = [
    "exact_utm",
    "fallback_commercial",
    "meta_pixel",
  ];
  const view: AttributionViewMode = allowedViews.includes(rawView as AttributionViewMode)
    ? (rawView as AttributionViewMode)
    : "exact_utm";

  const rawMode = pick("mode") ?? "simples";
  const mode: DiagnosticExperienceMode = rawMode === "avancado" ? "avancado" : "simples";

  return {
    preset,
    from: from <= to ? from : to,
    to: from <= to ? to : from,
    conta: pick("conta") ?? "all",
    view,
    mode,
    perfil: pick("perfil") ?? "default",
  };
}

async function fetchDeduplicatedAccountReach(
  metaAccountExternalId: string,
  accessToken: string,
  since: string,
  until: string,
): Promise<number | null> {
  if (!metaAccountExternalId || !accessToken || !since || !until) return null;
  const cleanId = metaAccountExternalId.trim().replace(/^act_/, "");
  const cacheKey = `${cleanId}:${since}:${until}`;
  const cached = REACH_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/act_${cleanId}/insights`);
    url.searchParams.set("fields", "reach");
    url.searchParams.set("time_range", JSON.stringify({ since, until }));
    url.searchParams.set("access_token", accessToken);

    const res = await fetch(url.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      REACH_CACHE.set(cacheKey, { value: null, expiresAt: Date.now() + 60_000 });
      return null;
    }
    const json = (await res.json()) as { data?: { reach?: string | number }[] };
    const rawReach = json.data?.[0]?.reach;
    const val =
      rawReach !== undefined && rawReach !== null && Number.isFinite(Number(rawReach))
        ? Math.round(Number(rawReach))
        : null;
    REACH_CACHE.set(cacheKey, { value: val, expiresAt: Date.now() + 60_000 });
    return val;
  } catch {
    REACH_CACHE.set(cacheKey, { value: null, expiresAt: Date.now() + 30_000 });
    return null;
  }
}

export async function getDiagnosticoData(
  rawFilters: DiagnosticoFilters,
): Promise<DiagnosticoPayload> {
  const today = formatDateInTZ(new Date());
  const emptyHealth: HotmartChannelHealthSummary = {
    api: {
      status: "not_configured",
      message: "Conecte a Hotmart em Integrações para validar API e Histórico.",
    },
    webhook: {
      configured: false,
      status: "missing",
      message: "Nenhum webhook Hotmart configurado.",
    },
  };

  if (!isSupabaseConfigured) {
    const report = evaluateDiagnosticReport({
      since: rawFilters.from,
      until: rawFilters.to,
      preset: rawFilters.preset,
      dashboardId: null,
      dashboardName: "Dashboard Principal",
      attributionView: rawFilters.view,
      profile: DEFAULT_FINANCIAL_PROFILE,
      metaRows: [],
      orders: [],
      telemetryEvents: [],
      experiments: [],
      hotmartHealth: emptyHealth,
      activeAdAccountsCount: 0,
    });
    return {
      report,
      filters: rawFilters,
      accounts: [],
      experiments: [],
      savedProfiles: [],
      migration008Applied: true,
      telemetryTokenId: null,
      isDefaultDashboard: true,
      activeHotmartWebhook: null,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(supabase);

  if (!user) {
    const report = evaluateDiagnosticReport({
      since: rawFilters.from,
      until: rawFilters.to,
      preset: rawFilters.preset,
      dashboardId: activeDashboardId,
      dashboardName: "Dashboard Principal",
      attributionView: rawFilters.view,
      profile: DEFAULT_FINANCIAL_PROFILE,
      metaRows: [],
      orders: [],
      telemetryEvents: [],
      experiments: [],
      hotmartHealth: emptyHealth,
      activeAdAccountsCount: 0,
    });
    return {
      report,
      filters: rawFilters,
      accounts: [],
      experiments: [],
      savedProfiles: [],
      migration008Applied: true,
      telemetryTokenId: null,
      isDefaultDashboard,
      activeHotmartWebhook: null,
    };
  }

  // Dashboard title + accounts
  const dashPromise = activeDashboardId
    ? supabase
        .from("dashboards")
        .select("id,name")
        .eq("id", activeDashboardId)
        .maybeSingle()
    : Promise.resolve({ data: null });

  const accountsPromise = loadDashboardAdAccounts(
    supabase,
    activeDashboardId,
    isDefaultDashboard,
  );

  // Profiles & Experiments (graceful when migration 008 is pending)
  const profPromise = activeDashboardId
    ? supabase
        .from("product_financial_profiles")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("updated_at", { ascending: false })
    : supabase
        .from("product_financial_profiles")
        .select("*")
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .order("updated_at", { ascending: false });

  const expPromise = activeDashboardId
    ? supabase
        .from("campaign_experiments")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("created_at", { ascending: false })
        .limit(50)
    : supabase
        .from("campaign_experiments")
        .select("*")
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .order("created_at", { ascending: false })
        .limit(50);

  const pixelPromise = activeDashboardId
    ? supabase
        .from("pixels_config")
        .select("id")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .limit(1)
        .maybeSingle()
    : supabase
        .from("pixels_config")
        .select("id")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();

  const hotmartWhPromise = supabase
    .from("webhooks_config")
    .select("id,name,client_id,dashboard_id")
    .eq("user_id", user.id)
    .eq("platform", "hotmart")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(10);

  const [dashRes, accResult, profRes, expRes, pixelRes, hotmartWhRes] = await Promise.all([
    dashPromise,
    accountsPromise,
    profPromise,
    expPromise,
    pixelPromise,
    hotmartWhPromise,
  ]);

  const dashboardName =
    (dashRes.data as { name?: string } | null)?.name ?? "Dashboard Principal";

  const metaAccounts = accResult.accounts.filter((a) => a.platform === "meta");
  const filteredAccounts =
    rawFilters.conta !== "all"
      ? metaAccounts.filter((a) => a.id === rawFilters.conta)
      : metaAccounts;
  const activeAccountIds = filteredAccounts.map((a) => a.id);

  let migration008Applied = true;
  if (isMissingTableError(profRes.error) || isMissingTableError(expRes.error)) {
    migration008Applied = false;
  }

  const savedProfiles: ProductFinancialProfileInput[] = !profRes.error && profRes.data
    ? (profRes.data as Record<string, unknown>[]).map((row) =>
        normalizeProfile({
          id: String(row.id),
          dashboardId: row.dashboard_id ? String(row.dashboard_id) : null,
          productKey: String(row.product_key ?? "default"),
          productName: String(row.product_name ?? "Produto padrão"),
          externalProductId: row.external_product_id ? String(row.external_product_id) : null,
          offerCodes: Array.isArray(row.offer_codes) ? row.offer_codes.map(String) : [],
          planPrices: Array.isArray(row.plan_prices)
            ? row.plan_prices.map(Number).filter(Number.isFinite)
            : [],
          netRevenuePerOrder:
            row.net_revenue_per_order !== null && row.net_revenue_per_order !== undefined
              ? Number(row.net_revenue_per_order)
              : null,
          targetMarginPct: Number(row.target_margin_pct ?? 20),
          additionalVariableCost: Number(row.additional_variable_cost ?? 0),
          mediaCostMultiplier: Number(row.media_cost_multiplier ?? 1),
          cpaTarget:
            row.cpa_target !== null && row.cpa_target !== undefined
              ? Number(row.cpa_target)
              : null,
          adTestLimit:
            row.ad_test_limit !== null && row.ad_test_limit !== undefined
              ? Number(row.ad_test_limit)
              : null,
          campaignTestLimit:
            row.campaign_test_limit !== null && row.campaign_test_limit !== undefined
              ? Number(row.campaign_test_limit)
              : null,
          limitIsMediaOnly: row.limit_is_media_only !== false,
          attributionWindowDays: Number(row.attribution_window_days ?? 7),
          lossTolerance: Number(row.loss_tolerance ?? 0),
          commercialCoverageStart: row.commercial_coverage_start
            ? String(row.commercial_coverage_start)
            : null,
          isReferenceActivated: row.is_reference_activated !== false,
          referenceNotes: row.reference_notes ? String(row.reference_notes) : null,
          benchmarks: (row.benchmarks as DiagnosticBenchmarks | undefined) ?? undefined,
          sufficiency: (row.sufficiency as DiagnosticSufficiency | undefined) ?? undefined,
        }),
      )
    : [];

  const activeProfile =
    savedProfiles.find((p) => p.productKey === rawFilters.perfil) ??
    savedProfiles.find((p) => p.productKey === "default") ??
    savedProfiles[0] ??
    DEFAULT_FINANCIAL_PROFILE;

  const experiments: DiagnosticExperimentRow[] = !expRes.error && expRes.data
    ? (expRes.data as Record<string, unknown>[]).map((row) => ({
        id: String(row.id),
        dashboardId: row.dashboard_id ? String(row.dashboard_id) : null,
        campaignId: row.campaign_id ? String(row.campaign_id) : null,
        adsetId: row.adset_id ? String(row.adset_id) : null,
        adId: row.ad_id ? String(row.ad_id) : null,
        hypothesis: String(row.hypothesis ?? ""),
        creativeName: row.creative_name ? String(row.creative_name) : null,
        hookDescription: row.hook_description ? String(row.hook_description) : null,
        personaTarget: row.persona_target ? String(row.persona_target) : null,
        attractedAudienceNote: row.attracted_audience_note
          ? String(row.attracted_audience_note)
          : null,
        pageVersion: row.page_version ? String(row.page_version) : null,
        startedAt: String(row.started_at ?? today),
        maxInvestment:
          row.max_investment !== null && row.max_investment !== undefined
            ? Number(row.max_investment)
            : null,
        budgetMode: row.budget_mode ? String(row.budget_mode) : null,
        changeMade: row.change_made ? String(row.change_made) : null,
        outcomeStatus: (String(row.outcome_status ?? "running") as DiagnosticExperimentRow["outcomeStatus"]),
        resultNotes: row.result_notes ? String(row.result_notes) : null,
        createdAt: String(row.created_at ?? ""),
      }))
    : [];

  // Resolve intelligent delivery window [since, until]
  let since = rawFilters.from;
  let until = rawFilters.to;

  if (rawFilters.preset !== "custom" && activeAccountIds.length > 0) {
    const lookbackStart = addDays(today, -89);
    const { data: dateRows } = await supabase
      .from("meta_metrics")
      .select("date,impressions,spend")
      .in("ad_account_id", activeAccountIds)
      .gte("date", lookbackStart)
      .lte("date", today);

    const deliveryDatesSet = new Set<string>();
    for (const r of (dateRows ?? []) as { date: string; impressions: number; spend: number }[]) {
      if (Number(r.impressions || 0) > 0 || Number(r.spend || 0) > 0) {
        deliveryDatesSet.add(r.date);
      }
    }
    const sortedDelivery = [...deliveryDatesSet].sort(); // ascending

    if (rawFilters.preset === "last_3_delivery_days") {
      if (sortedDelivery.length > 0) {
        const last3 = sortedDelivery.slice(-3);
        since = last3[0];
        until = last3[last3.length - 1];
      } else {
        since = addDays(today, -2);
        until = today;
      }
    } else if (rawFilters.preset === "last_7_delivery_days") {
      if (sortedDelivery.length > 0) {
        const last7 = sortedDelivery.slice(-7);
        since = last7[0];
        until = last7[last7.length - 1];
      } else {
        since = addDays(today, -6);
        until = today;
      }
    } else if (rawFilters.preset === "last_30d") {
      since = addDays(today, -29);
      until = today;
    } else if (rawFilters.preset === "since_test_start") {
      const runningStarts = experiments
        .filter((e) => e.outcomeStatus === "running" || e.outcomeStatus === "promising")
        .map((e) => e.startedAt)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      if (runningStarts.length > 0) {
        since = runningStarts[0];
      } else if (sortedDelivery.length > 0) {
        since = sortedDelivery[0];
      } else {
        since = addDays(today, -13);
      }
      until = today;
    } else if (rawFilters.preset === "last_active_period") {
      if (sortedDelivery.length > 0) {
        const latest = sortedDelivery[sortedDelivery.length - 1];
        since = addDays(latest, -6);
        until = latest;
      } else {
        since = addDays(today, -6);
        until = today;
      }
    }
  } else if (rawFilters.preset === "last_30d") {
    since = addDays(today, -29);
    until = today;
  }

  const resolvedFilters: DiagnosticoFilters = {
    ...rawFilters,
    from: since,
    to: until,
  };

  // Query Meta Metrics (full 008 columns with fallback to 21 base columns)
  let rawMetaRows: Record<string, unknown>[] = [];
  if (activeAccountIds.length > 0) {
    const fullMetaRes = await supabase
      .from("meta_metrics")
      .select(
        "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,reach,link_clicks,landing_page_views,add_to_cart,initiate_checkout,total_clicks,outbound_clicks,video_plays,video_3s_views,thruplays,video_avg_time_sec,video_p25,video_p50,video_p75,video_p95,video_p100,meta_purchases,meta_purchase_value,effective_status,paused_at,budget_type,creative_format,thumbnail_url,video_duration_sec",
      )
      .in("ad_account_id", activeAccountIds)
      .gte("date", since)
      .lte("date", until);

    if (isMissingColumnError(fullMetaRes.error)) {
      migration008Applied = false;
      const baseMetaRes = await supabase
        .from("meta_metrics")
        .select(
          "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,reach,link_clicks,landing_page_views,add_to_cart,initiate_checkout",
        )
        .in("ad_account_id", activeAccountIds)
        .gte("date", since)
        .lte("date", until);
      rawMetaRows = (baseMetaRes.data ?? []) as Record<string, unknown>[];
    } else {
      rawMetaRows = (fullMetaRes.data ?? []) as Record<string, unknown>[];
    }
  }

  const accById = new Map(metaAccounts.map((a) => [a.id, a]));
  const metaRows: DiagnosticRawMetaRow[] = rawMetaRows.map((r) => {
    const accInfo = accById.get(String(r.ad_account_id));
    return {
      adAccountId: String(r.ad_account_id),
      adAccountName: accInfo?.name ?? null,
      currency: "BRL",
      date: String(r.date),
      campaignId: String(r.campaign_id ?? r.campaign_name ?? ""),
      campaignName: String(r.campaign_name ?? r.campaign_id ?? "Sem campanha"),
      adsetId: r.adset_id ? String(r.adset_id) : null,
      adsetName: r.adset_name ? String(r.adset_name) : null,
      adId: r.ad_id ? String(r.ad_id) : null,
      adName: r.ad_name ? String(r.ad_name) : null,
      status: r.status ? String(r.status) : null,
      effectiveStatus: r.effective_status ? String(r.effective_status) : null,
      pausedAt: r.paused_at ? String(r.paused_at) : null,
      budget:
        r.budget !== null && r.budget !== undefined ? Number(r.budget) : null,
      budgetType: r.budget_type ? String(r.budget_type) : null,
      creativeFormat: r.creative_format ? String(r.creative_format) : null,
      thumbnailUrl: r.thumbnail_url ? String(r.thumbnail_url) : null,
      videoDurationSec:
        r.video_duration_sec !== null && r.video_duration_sec !== undefined
          ? Number(r.video_duration_sec)
          : null,
      spend: Number(r.spend ?? 0),
      impressions: Number(r.impressions ?? 0),
      reach: Number(r.reach ?? 0),
      totalClicks:
        r.total_clicks !== null && r.total_clicks !== undefined
          ? Number(r.total_clicks)
          : null,
      linkClicks: Number(r.link_clicks ?? 0),
      outboundClicks:
        r.outbound_clicks !== null && r.outbound_clicks !== undefined
          ? Number(r.outbound_clicks)
          : null,
      landingPageViews: Number(r.landing_page_views ?? 0),
      addToCart: Number(r.add_to_cart ?? 0),
      initiateCheckout: Number(r.initiate_checkout ?? 0),
      metaPurchases:
        r.meta_purchases !== null && r.meta_purchases !== undefined
          ? Number(r.meta_purchases)
          : null,
      metaPurchaseValue:
        r.meta_purchase_value !== null && r.meta_purchase_value !== undefined
          ? Number(r.meta_purchase_value)
          : null,
      videoPlays:
        r.video_plays !== null && r.video_plays !== undefined ? Number(r.video_plays) : null,
      video3sViews:
        r.video_3s_views !== null && r.video_3s_views !== undefined
          ? Number(r.video_3s_views)
          : null,
      thruplays:
        r.thruplays !== null && r.thruplays !== undefined ? Number(r.thruplays) : null,
      videoAvgTimeSec:
        r.video_avg_time_sec !== null && r.video_avg_time_sec !== undefined
          ? Number(r.video_avg_time_sec)
          : null,
      videoP25: r.video_p25 !== null && r.video_p25 !== undefined ? Number(r.video_p25) : null,
      videoP50: r.video_p50 !== null && r.video_p50 !== undefined ? Number(r.video_p50) : null,
      videoP75: r.video_p75 !== null && r.video_p75 !== undefined ? Number(r.video_p75) : null,
      videoP95: r.video_p95 !== null && r.video_p95 !== undefined ? Number(r.video_p95) : null,
      videoP100: r.video_p100 !== null && r.video_p100 !== undefined ? Number(r.video_p100) : null,
    };
  });

  // Deduplicated account reach (only when single Meta account selected with token & multi-day)
  let accountDeduplicatedReach: number | null = null;
  if (filteredAccounts.length === 1 && since !== until) {
    const acc = filteredAccounts[0];
    const token = (acc.access_token || process.env.META_ACCESS_TOKEN || "").trim();
    if (token) {
      accountDeduplicatedReach = await fetchDeduplicatedAccountReach(
        acc.account_id,
        token,
        since,
        until,
      );
    }
  }

  // Orders within window (+ attribution padding so window match works; filtered strictly later), PII-free
  const ordersSinceIso = `${addDays(since, -1)}T00:00:00.000Z`;
  const ordersUntilIso = `${addDays(until, 1)}T23:59:59.999Z`;
  const buildOrdersQuery = (withDash: boolean) =>
    supabase
      .from("sales_orders")
      .select(
        withDash
          ? "id,platform,external_order_id,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,created_at,dashboard_id"
          : "id,platform,external_order_id,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,created_at",
      )
      .eq("user_id", user.id)
      .gte("created_at", ordersSinceIso)
      .lte("created_at", ordersUntilIso)
      .order("created_at", { ascending: false })
      .limit(5000);

  const telemetryPromise = activeDashboardId
    ? supabase
        .from("page_telemetry_events")
        .select(
          "session_key,page_url,page_version,utm_campaign,utm_medium,utm_content,utm_term,stage,plan_slot,occurred_at",
        )
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .gte("occurred_at", ordersSinceIso)
        .lte("occurred_at", ordersUntilIso)
        .limit(5000)
    : supabase
        .from("page_telemetry_events")
        .select(
          "session_key,page_url,page_version,utm_campaign,utm_medium,utm_content,utm_term,stage,plan_slot,occurred_at",
        )
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .gte("occurred_at", ordersSinceIso)
        .lte("occurred_at", ordersUntilIso)
        .limit(5000);

  const hotmartPromise = probeHotmartIntegrationHealth(
    supabase,
    user.id,
    activeDashboardId,
  ).catch(() => null);

  const [initialOrdersRes, telemetryRes, rawHotmartHealth] = await Promise.all([
    buildOrdersQuery(true),
    telemetryPromise,
    hotmartPromise,
  ]);

  let ordersRes = initialOrdersRes;
  if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
    ordersRes = await buildOrdersQuery(false);
  }

  if (isMissingTableError(telemetryRes.error)) {
    migration008Applied = false;
  }

  type RawDbOrderRow = {
    id: string;
    platform: string;
    external_order_id: string;
    product_name: string;
    status: string;
    payment_method: string | null;
    gross_amount: number;
    net_amount: number;
    utm_source: string | null;
    utm_campaign: string | null;
    utm_medium: string | null;
    utm_content: string | null;
    utm_term: string | null;
    sck: string | null;
    xcod: string | null;
    created_at: string;
    dashboard_id?: string | null;
  };

  const rawFetchedOrders = ((ordersRes.data ?? []) as unknown as RawDbOrderRow[]).filter(
    (o) => !isSyntheticFunnelTestOrder(o),
  );

  const routingCtx = await loadOrderRoutingContext(supabase, user.id, rawFetchedOrders);
  const scopedOrders: DiagnosticRawOrder[] = rawFetchedOrders
    .filter((o) =>
      orderBelongsToDashboard(o, activeDashboardId, isDefaultDashboard, routingCtx),
    )
    .map((o) => ({
      id: o.id,
      platform: o.platform,
      externalOrderId: o.external_order_id,
      productName: o.product_name,
      status: o.status,
      paymentMethod: o.payment_method,
      grossAmount: Number(o.gross_amount ?? 0),
      netAmount: Number(o.net_amount ?? 0),
      utmSource: o.utm_source,
      utmCampaign: o.utm_campaign,
      utmMedium: o.utm_medium,
      utmContent: o.utm_content,
      utmTerm: o.utm_term,
      sck: o.sck,
      xcod: o.xcod,
      createdAt: o.created_at,
    }));

  const telemetryEvents: DiagnosticTelemetryRow[] =
    !telemetryRes.error && telemetryRes.data
      ? (telemetryRes.data as Record<string, unknown>[]).map((t) => ({
          sessionKey: String(t.session_key ?? ""),
          pageUrl: t.page_url ? String(t.page_url) : null,
          pageVersion: t.page_version ? String(t.page_version) : null,
          utmCampaign: t.utm_campaign ? String(t.utm_campaign) : null,
          utmMedium: t.utm_medium ? String(t.utm_medium) : null,
          utmContent: t.utm_content ? String(t.utm_content) : null,
          utmTerm: t.utm_term ? String(t.utm_term) : null,
          stage: String(t.stage ?? ""),
          planSlot: t.plan_slot ? String(t.plan_slot) : null,
          occurredAt: String(t.occurred_at ?? ""),
        }))
      : [];

  let hotmartHealth: HotmartChannelHealthSummary = emptyHealth;
  if (rawHotmartHealth) {
    const apiStatus: HotmartChannelHealthSummary["api"]["status"] =
      rawHotmartHealth.api.status === "healthy"
        ? "connected"
        : rawHotmartHealth.api.status === "auth_error"
          ? "auth_error"
          : rawHotmartHealth.api.status === "missing_credentials"
            ? "not_configured"
            : "network_error";

    const whStatus: HotmartChannelHealthSummary["webhook"]["status"] =
      rawHotmartHealth.webhook.status === "healthy" && rawHotmartHealth.webhook.failedCount === 0
        ? "healthy"
        : rawHotmartHealth.webhook.status === "stale" || rawHotmartHealth.webhook.failedCount > 0
          ? "warning"
          : rawHotmartHealth.webhook.status === "no_events"
            ? "no_events_yet"
            : "missing";

    hotmartHealth = {
      api: {
        status: apiStatus,
        message: rawHotmartHealth.api.messagePtBr,
        httpStatus: rawHotmartHealth.api.httpStatus,
        lastSuccessAt: rawHotmartHealth.coverage.lastValidSyncAt,
      },
      webhook: {
        configured: rawHotmartHealth.webhook.activeWebhooksCount > 0,
        status: whStatus,
        message: rawHotmartHealth.coverage.summaryPtBr,
        lastEventAt: rawHotmartHealth.webhook.lastEventAt,
      },
      coverage: {
        dashboardScopedOrders: scopedOrders.length,
        earliestOrderAt: rawHotmartHealth.coverage.earliestOrderAt,
        latestOrderAt: rawHotmartHealth.coverage.latestOrderAt,
      },
    };
  }

  const hotmartWhRows = (hotmartWhRes.data ?? []) as {
    id: string;
    name: string;
    client_id: string | null;
    dashboard_id?: string | null;
  }[];
  const preferredHotmartWh =
    (activeDashboardId
      ? hotmartWhRows.find((w) => w.dashboard_id === activeDashboardId)
      : null) ??
    hotmartWhRows[0] ??
    null;

  const syncDates = filteredAccounts
    .map((a) => a.last_sync_at)
    .filter((d): d is string => Boolean(d))
    .sort();
  const metaLastSyncAt = syncDates[syncDates.length - 1] ?? null;

  const report = evaluateDiagnosticReport({
    since,
    until,
    preset: rawFilters.preset,
    dashboardId: activeDashboardId,
    dashboardName,
    attributionView: rawFilters.view,
    profile: activeProfile,
    metaRows,
    orders: scopedOrders,
    telemetryEvents,
    experiments,
    hotmartHealth,
    accountDeduplicatedReach,
    metaLastSyncAt,
    activeAdAccountsCount: filteredAccounts.length,
  });

  return {
    report,
    filters: resolvedFilters,
    accounts: metaAccounts.map((a) => ({
      id: a.id,
      name: a.name,
      accountId: a.account_id,
      lastSyncAt: a.last_sync_at,
    })),
    experiments,
    savedProfiles,
    migration008Applied,
    telemetryTokenId: (pixelRes.data as { id?: string } | null)?.id ?? null,
    isDefaultDashboard,
    activeHotmartWebhook: preferredHotmartWh
      ? {
          id: String(preferredHotmartWh.id),
          name: String(preferredHotmartWh.name),
          clientId: preferredHotmartWh.client_id ? String(preferredHotmartWh.client_id) : null,
        }
      : null,
  };
}

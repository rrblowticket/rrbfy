import { selectCampaignProfile, campaignIdFromProfile } from "@/lib/diagnostico/low-ticket";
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
import {
  isSyntheticWebhookSmokeTestOrder,
  purgeSyntheticSmokeTestOrders,
} from "@/lib/webhooks/normalize";
import {
  fetchLiveMetaAccountAdsCatalog,
  isSyntheticCsvAdId,
  resolveAdStatusFromCatalog,
  type LiveMetaAccountAdsCatalog,
} from "@/lib/meta/ad-status";
import { extractTestShortId } from "@/lib/tracking/sck";
import { buildAdCompositeKey } from "@/lib/diagnostico/math";
import { evaluateDiagnosticReport } from "@/lib/diagnostico/engine";
import { loadDecisionLiveContextReadOnly } from "@/lib/diagnostico/decision/live-budget";
import { resolveDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import { computeComparisonRange } from "@/lib/diagnostico/decision/temporal-comparison";
import { DEFAULT_FINANCIAL_PROFILE, normalizeProfile } from "@/lib/diagnostico/profiles";
import {
  addDays,
  formatDateInTZ,
  resolveDiagnosticoFilters,
  SAO_PAULO_TZ,
  type DiagnosticoFilters,
} from "@/lib/data/diagnostico-filters";
import type {
  DiagnosticBenchmarks,
  DiagnosticExperimentRow,
  DiagnosticRawMetaRow,
  DiagnosticRawOrder,
  DiagnosticReport,
  DiagnosticSufficiency,
  DiagnosticTelemetryRow,
  DiagnosticTestRound,
  HotmartChannelHealthSummary,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";

export { resolveDiagnosticoFilters, type DiagnosticoFilters };

const GRAPH_VERSION = "v21.0";

const REACH_CACHE = new Map<string, { value: number | null; expiresAt: number }>();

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
  testRounds: DiagnosticTestRound[];
  savedPreferences: Record<string, unknown> | null;
  timezone: string;
  lastActivePeriodRange: { from: string; to: string } | null;
  filterOptions: {
    campaigns: { id: string; name: string }[];
    adsets: { id: string; name: string; campaignId: string }[];
    ads: {
      compositeKey: string;
      adId: string;
      name: string;
      campaignId: string;
      adsetId: string | null;
    }[];
  };
  migration008Applied: boolean;
  migration009Applied: boolean;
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
      statusFilter: rawFilters.status,
      isPartialDay: rawFilters.to >= today,
    });
    return {
      report,
      filters: rawFilters,
      accounts: [],
      experiments: [],
      savedProfiles: [],
      testRounds: [],
      savedPreferences: null,
      timezone: SAO_PAULO_TZ,
      lastActivePeriodRange: null,
      filterOptions: { campaigns: [], adsets: [], ads: [] },
      migration008Applied: true,
      migration009Applied: true,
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
      statusFilter: rawFilters.status,
      isPartialDay: rawFilters.to >= today,
    });
    return {
      report,
      filters: rawFilters,
      accounts: [],
      experiments: [],
      savedProfiles: [],
      testRounds: [],
      savedPreferences: null,
      timezone: SAO_PAULO_TZ,
      lastActivePeriodRange: null,
      filterOptions: { campaigns: [], adsets: [], ads: [] },
      migration008Applied: true,
      migration009Applied: true,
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
        .select("id,status,ic_enabled")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .limit(10)
    : supabase
        .from("pixels_config")
        .select("id,status,ic_enabled")
        .eq("user_id", user.id)
        .limit(10);

  const hotmartWhPromise = supabase
    .from("webhooks_config")
    .select("id,name,client_id,dashboard_id")
    .eq("user_id", user.id)
    .eq("platform", "hotmart")
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(10);

  const roundsPromise = activeDashboardId
    ? supabase
        .from("diagnostic_test_rounds")
        .select("*")
        .eq("user_id", user.id)
        .eq("dashboard_id", activeDashboardId)
        .order("started_at", { ascending: false })
        .limit(50)
    : supabase
        .from("diagnostic_test_rounds")
        .select("*")
        .eq("user_id", user.id)
        .order("started_at", { ascending: false })
        .limit(50);

  const prefsPromise = supabase
    .from("diagnostic_user_preferences")
    .select("preferences")
    .eq("user_id", user.id)
    .eq("dashboard_key", activeDashboardId ?? "default")
    .maybeSingle();

  const [dashRes, accResult, profRes, expRes, initialPixelRes, hotmartWhRes, roundsRes, prefsRes] =
    await Promise.all([
      dashPromise,
      accountsPromise,
      profPromise,
      expPromise,
      pixelPromise,
      hotmartWhPromise,
      roundsPromise,
      prefsPromise,
    ]);

  let pixelRes: { data: { id: string; status?: string; ic_enabled?: boolean | null }[] | null } = {
    data: (initialPixelRes.data ?? null) as
      | { id: string; status?: string; ic_enabled?: boolean | null }[]
      | null,
  };
  if (isMissingColumnError(initialPixelRes.error)) {
    const fallbackPx = activeDashboardId
      ? await supabase
          .from("pixels_config")
          .select("id,status")
          .eq("user_id", user.id)
          .eq("dashboard_id", activeDashboardId)
          .limit(10)
      : await supabase.from("pixels_config").select("id,status").eq("user_id", user.id).limit(10);
    pixelRes = {
      data: (fallbackPx.data ?? null) as { id: string; status?: string }[] | null,
    };
  }

  let migration009Applied =
    !isMissingTableError(roundsRes.error) && !isMissingTableError(prefsRes.error);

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

  const activeProfile = selectCampaignProfile(savedProfiles, rawFilters.campanha, rawFilters.view === "exact_utm", DEFAULT_FINANCIAL_PROFILE, rawFilters.perfil);
  const campaignScope = campaignIdFromProfile(activeProfile);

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

  const allTestRounds: DiagnosticTestRound[] =
    !roundsRes.error && roundsRes.data
      ? (roundsRes.data as Record<string, unknown>[]).map((r) => ({
          id: String(r.id),
          dashboardId: r.dashboard_id ? String(r.dashboard_id) : null,
          name: String(r.name ?? "Rodada"),
          productKey: String(r.product_key ?? "default"),
          productName: r.product_name ? String(r.product_name) : null,
          accountId: r.account_id ? String(r.account_id) : null,
          campaignId: r.campaign_id ? String(r.campaign_id) : null,
          participantAdKeys: Array.isArray(r.participant_ad_keys)
            ? r.participant_ad_keys.map(String)
            : [],
          startedAt: String(r.started_at ?? today).slice(0, 10),
          endedAt: r.ended_at ? String(r.ended_at).slice(0, 10) : null,
          status: (["running", "completed", "paused", "inconclusive"].includes(
            String(r.status),
          )
            ? String(r.status)
            : "running") as DiagnosticTestRound["status"],
          cpaTarget:
            r.cpa_target !== null && r.cpa_target !== undefined
              ? Number(r.cpa_target)
              : null,
          adSpendLimit:
            r.ad_spend_limit !== null && r.ad_spend_limit !== undefined
              ? Number(r.ad_spend_limit)
              : null,
          totalSpendLimit:
            r.total_spend_limit !== null && r.total_spend_limit !== undefined
              ? Number(r.total_spend_limit)
              : null,
          plannedDailyBudgetPerAd:
            r.planned_daily_budget_per_ad !== null &&
            r.planned_daily_budget_per_ad !== undefined
              ? Number(r.planned_daily_budget_per_ad)
              : null,
          plannedDays:
            r.planned_days !== null && r.planned_days !== undefined
              ? Number(r.planned_days)
              : null,
          hypothesis: r.hypothesis ? String(r.hypothesis) : null,
          notes: r.notes ? String(r.notes) : null,
          createdAt: r.created_at ? String(r.created_at) : undefined,
        }))
      : [];

  const testRounds = allTestRounds.filter(r => campaignScope ? r.productKey === activeProfile.productKey : !r.productKey.startsWith("campaign:"));

  const savedPreferences =
    !prefsRes.error &&
    prefsRes.data &&
    typeof (prefsRes.data as { preferences?: unknown }).preferences === "object"
      ? ((prefsRes.data as { preferences?: Record<string, unknown> }).preferences ?? null)
      : null;

  // Auto-resolve unambiguous single running test round unless explicitly overridden
  const runningRounds = testRounds.filter((r) => r.status === "running");
  const selectedRoundId: string | null =
    rawFilters.rodada === "none"
      ? null
      : rawFilters.rodada !== "auto"
        ? (testRounds.find((r) => r.id === rawFilters.rodada)?.id ?? null)
        : runningRounds.length === 1
          ? runningRounds[0].id
          : null;
  const selectedRound = selectedRoundId
    ? (testRounds.find((r) => r.id === selectedRoundId) ?? null)
    : null;

  // Resolve intelligent delivery window [since, until] and last active range
  let since = rawFilters.from;
  let until = rawFilters.to;
  let sortedDelivery: string[] = [];

  if (activeAccountIds.length > 0) {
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
    sortedDelivery = [...deliveryDatesSet].sort(); // ascending
  }

  const lastActivePeriodRange =
    sortedDelivery.length > 0
      ? {
          from: sortedDelivery[Math.max(0, sortedDelivery.length - 3)],
          to: sortedDelivery[sortedDelivery.length - 1],
        }
      : null;

  if (rawFilters.preset === "today") {
    since = today;
    until = today;
  } else if (rawFilters.preset === "yesterday") {
    const yesterday = addDays(today, -1);
    since = yesterday;
    until = yesterday;
  } else if (rawFilters.preset === "last_30d") {
    since = addDays(today, -29);
    until = today;
  } else if (rawFilters.preset === "since_test_start") {
    if (selectedRound) {
      since = selectedRound.startedAt;
    } else {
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
    }
    until = today;
    if (since > until) since = until;
  } else if (rawFilters.preset === "last_3_delivery_days") {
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

  const resolvedFilters: DiagnosticoFilters = {
    ...rawFilters,
    from: since,
    to: until,
    rodada: rawFilters.rodada === "auto" ? (selectedRoundId ?? "none") : rawFilters.rodada,
  };

  const META_009_COLUMNS =
    "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,reach,link_clicks,landing_page_views,add_to_cart,initiate_checkout,total_clicks,outbound_clicks,video_plays,video_3s_views,thruplays,video_avg_time_sec,video_p25,video_p50,video_p75,video_p95,video_p100,meta_purchases,meta_purchase_value,effective_status,paused_at,budget_type,creative_format,thumbnail_url,video_duration_sec,ic_measured";
  const META_008_COLUMNS =
    "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,reach,link_clicks,landing_page_views,add_to_cart,initiate_checkout,total_clicks,outbound_clicks,video_plays,video_3s_views,thruplays,video_avg_time_sec,video_p25,video_p50,video_p75,video_p95,video_p100,meta_purchases,meta_purchase_value,effective_status,paused_at,budget_type,creative_format,thumbnail_url,video_duration_sec";
  const META_BASE_COLUMNS =
    "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,reach,link_clicks,landing_page_views,add_to_cart,initiate_checkout";

  const fetchMetaRange = async (fromDate: string, toDate: string): Promise<Record<string, unknown>[]> => {
    if (activeAccountIds.length === 0 || fromDate > toDate) return [];
    const res009 = await supabase
      .from("meta_metrics")
      .select(META_009_COLUMNS)
      .in("ad_account_id", activeAccountIds)
      .gte("date", fromDate)
      .lte("date", toDate)
      .order("date", { ascending: true });

    if (!res009.error) {
      return (res009.data ?? []) as unknown as Record<string, unknown>[];
    }
    if (isMissingColumnError(res009.error)) {
      if (/ic_measured/i.test(res009.error.message ?? "")) {
        migration009Applied = false;
      }
      const res008 = await supabase
        .from("meta_metrics")
        .select(META_008_COLUMNS)
        .in("ad_account_id", activeAccountIds)
        .gte("date", fromDate)
        .lte("date", toDate)
        .order("date", { ascending: true });
      if (!res008.error) {
        return (res008.data ?? []) as unknown as Record<string, unknown>[];
      }
      if (isMissingColumnError(res008.error)) {
        migration008Applied = false;
        const baseRes = await supabase
          .from("meta_metrics")
          .select(META_BASE_COLUMNS)
          .in("ad_account_id", activeAccountIds)
          .gte("date", fromDate)
          .lte("date", toDate)
          .order("date", { ascending: true });
        return (baseRes.data ?? []) as unknown as Record<string, unknown>[];
      }
    }
    return [];
  };

  const accById = new Map(metaAccounts.map((a) => [a.id, a]));
  const liveCatalogByAccId = new Map<string, LiveMetaAccountAdsCatalog>();
  const cleanExternalAcc = (raw: unknown) => String(raw ?? "").trim().replace(/^act_/, "");

  const normalizedAdsetId =
    rawFilters.conjunto &&
    rawFilters.conjunto.trim() !== "" &&
    rawFilters.conjunto.trim().toLowerCase() !== "all"
      ? rawFilters.conjunto.trim()
      : null;

  const liveDecisionAccountRecordId =
    rawFilters.conta !== "all" ? rawFilters.conta : filteredAccounts[0]?.id ?? null;

  const liveDecisionContext =
    campaignScope && activeDashboardId
      ? await loadDecisionLiveContextReadOnly({
          supabase,
          userId: user.id,
          dashboardId: activeDashboardId,
          adAccountRecordId: liveDecisionAccountRecordId,
          objectType: normalizedAdsetId ? "adset" : "campaign",
          objectId: normalizedAdsetId ?? campaignScope,
          expectedParentCampaignId: normalizedAdsetId ? campaignScope : null,
        })
      : null;

  // Map validated official currency from Meta Graph API strictly to the matching account only
  const liveCurrencyByAccId = new Map<string, string>();
  if (liveDecisionAccountRecordId && liveDecisionContext?.budget?.currency) {
    const matchedAcc = accById.get(liveDecisionAccountRecordId);
    if (
      matchedAcc &&
      cleanExternalAcc(matchedAcc.account_id) ===
        cleanExternalAcc(liveDecisionContext.budget.accountId)
    ) {
      liveCurrencyByAccId.set(
        matchedAcc.id,
        liveDecisionContext.budget.currency.trim().toUpperCase(),
      );
    }
  }

  const mapDbMetaRow = (r: Record<string, unknown>): DiagnosticRawMetaRow => {
    const adAccountId = String(r.ad_account_id);
    const accInfo = accById.get(adAccountId);
    const adId = r.ad_id ? String(r.ad_id) : null;
    const catalog = liveCatalogByAccId.get(adAccountId);
    const liveMeta = adId ? catalog?.ads.get(adId) : undefined;
    const dbStatus = r.status ? String(r.status) : null;
    const dbEffStatus = r.effective_status ? String(r.effective_status) : null;
    const resolvedEffStatus = resolveAdStatusFromCatalog(
      adId,
      catalog,
      dbEffStatus,
      dbStatus,
    );
    const rawBudget =
      r.budget !== null && r.budget !== undefined ? Number(r.budget) : null;
    const effectiveBudget =
      rawBudget !== null && rawBudget > 0
        ? rawBudget
        : (liveMeta?.budget ?? rawBudget);

    return {
      organizationId: user.id,
      adAccountId,
      adAccountName: accInfo?.name ?? null,
      currency:
        liveCurrencyByAccId.get(adAccountId) ??
        (typeof r.currency === "string" && r.currency.trim()
          ? r.currency.trim().toUpperCase()
          : null) ??
        (accInfo && typeof (accInfo as { currency?: unknown }).currency === "string" &&
          String((accInfo as { currency?: unknown }).currency).trim()
          ? String((accInfo as { currency?: unknown }).currency).trim().toUpperCase()
          : null) ??
        null,
      date: String(r.date),
      campaignId: String(r.campaign_id ?? r.campaign_name ?? ""),
      campaignName: String(r.campaign_name ?? r.campaign_id ?? "Sem campanha"),
      adsetId: r.adset_id ? String(r.adset_id) : null,
      adsetName: r.adset_name ? String(r.adset_name) : null,
      adId,
      adName: r.ad_name ? String(r.ad_name) : null,
      status: resolvedEffStatus,
      effectiveStatus: resolvedEffStatus,
      pausedAt: (r.paused_at ? String(r.paused_at) : null) ?? liveMeta?.paused_at ?? null,
      budget: effectiveBudget,
      budgetType:
        (r.budget_type ? String(r.budget_type) : null) ?? liveMeta?.budget_type ?? null,
      creativeFormat:
        (r.creative_format ? String(r.creative_format) : null) ??
        liveMeta?.creative_format ??
        null,
      thumbnailUrl:
        (r.thumbnail_url ? String(r.thumbnail_url) : null) ??
        liveMeta?.thumbnail_url ??
        null,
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
      lpvMeasured: r.landing_page_views !== null && r.landing_page_views !== undefined,
      icValueAvailable: r.initiate_checkout !== null && r.initiate_checkout !== undefined,
      addToCart: Number(r.add_to_cart ?? 0),
      initiateCheckout: Number(r.initiate_checkout ?? 0),
      icMeasured:
        r.ic_measured !== undefined && r.ic_measured !== null
          ? Boolean(r.ic_measured)
          : null,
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
  };

  // 1. Histórico tab: strictly equal-duration previous window matching [since, until]
  const startMs = new Date(`${since}T00:00:00Z`).getTime();
  const endMs = new Date(`${until}T00:00:00Z`).getTime();
  const durationDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  const prevUntil = addDays(since, -1);
  const prevSince = addDays(prevUntil, -(durationDays - 1));

  // 2. Decision Engine: separate comparison window driven by configured comparisonWindowDays
  const comparisonWindowDays = resolveDecisionSettings(activeProfile).comparisonWindowDays;
  const decisionPrevRange = computeComparisonRange(since, until, comparisonWindowDays);
  const needSeparateDecisionPrev =
    decisionPrevRange.prevSince !== prevSince || decisionPrevRange.prevUntil !== prevUntil;

  // Query current period, previous period, round history (if earlier than since), earliest account date, and live Meta ad catalogs
  const roundStartNeed =
    selectedRound && selectedRound.startedAt < since ? selectedRound.startedAt : null;

  const liveCatalogsPromise = Promise.all(
    filteredAccounts.map(async (acc) => {
      const token = (acc.access_token || process.env.META_ACCESS_TOKEN || "").trim();
      if (!token || !acc.account_id || acc.account_id === "csv_import") return null;
      const cat = await fetchLiveMetaAccountAdsCatalog(acc.account_id, token, {
        timeoutMs: 3500,
      }).catch(() => null);
      return cat && cat.fetchedOk ? { id: acc.id, catalog: cat } : null;
    }),
  );

  const [
    rawMetaRows,
    rawPrevMetaRows,
    rawDecisionPrevExtraRows,
    rawRoundHistoryRows,
    earliestMetaRes,
    liveCatalogEntries,
  ] = await Promise.all([
    fetchMetaRange(since, until),
    fetchMetaRange(prevSince, prevUntil),
    needSeparateDecisionPrev
      ? fetchMetaRange(decisionPrevRange.prevSince, decisionPrevRange.prevUntil)
      : Promise.resolve(null),
    roundStartNeed ? fetchMetaRange(roundStartNeed, until) : Promise.resolve([]),
    activeAccountIds.length > 0
      ? supabase
          .from("meta_metrics")
          .select("date")
          .in("ad_account_id", activeAccountIds)
          .order("date", { ascending: true })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    liveCatalogsPromise,
  ]);
  const rawDecisionPrevMetaRows = rawDecisionPrevExtraRows ?? rawPrevMetaRows;

  for (const entry of liveCatalogEntries) {
    if (entry) liveCatalogByAccId.set(entry.id, entry.catalog);
  }

  // Auto-heal stale historical statuses / missing thumbnails detected via live Meta catalog
  const staleMetaMap = new Map<
    string,
    { adAccountId: string; adId: string; liveStatus: string; liveThumb: string | null }
  >();
  for (const r of [...rawMetaRows, ...rawPrevMetaRows, ...rawRoundHistoryRows]) {
    if (staleMetaMap.size >= 50) break;
    const adAccountId = String(r.ad_account_id ?? "");
    const adId = r.ad_id ? String(r.ad_id) : "";
    if (!adAccountId || !adId || isSyntheticCsvAdId(adId)) continue;
    const catalog = liveCatalogByAccId.get(adAccountId);
    if (!catalog?.fetchedOk) continue;
    const dbStatus = r.status ? String(r.status) : null;
    const dbEffStatus = r.effective_status ? String(r.effective_status) : null;
    const liveStatus = resolveAdStatusFromCatalog(adId, catalog, dbEffStatus, dbStatus);
    const liveThumb = catalog.ads.get(adId)?.thumbnail_url ?? null;
    const currentNorm = (dbEffStatus ?? dbStatus ?? "ACTIVE").trim().toUpperCase();
    const needsStatusFix =
      currentNorm !== liveStatus ||
      (dbStatus ?? "").trim().toUpperCase() !== liveStatus;
    const needsThumbFix = migration008Applied && !r.thumbnail_url && Boolean(liveThumb);
    if (needsStatusFix || needsThumbFix) {
      staleMetaMap.set(`${adAccountId}::${adId}`, {
        adAccountId,
        adId,
        liveStatus,
        liveThumb: needsThumbFix ? liveThumb : null,
      });
    }
  }
  if (staleMetaMap.size > 0) {
    await Promise.allSettled(
      Array.from(staleMetaMap.values()).map(async (item) => {
        if (migration008Applied) {
          const patch: Record<string, unknown> = {
            status: item.liveStatus,
            effective_status: item.liveStatus,
          };
          if (item.liveThumb) patch.thumbnail_url = item.liveThumb;
          const res = await supabase
            .from("meta_metrics")
            .update(patch)
            .eq("ad_account_id", item.adAccountId)
            .eq("ad_id", item.adId);
          if (isMissingColumnError(res.error)) {
            await supabase
              .from("meta_metrics")
              .update({ status: item.liveStatus })
              .eq("ad_account_id", item.adAccountId)
              .eq("ad_id", item.adId);
          }
        } else {
          await supabase
            .from("meta_metrics")
            .update({ status: item.liveStatus })
            .eq("ad_account_id", item.adAccountId)
            .eq("ad_id", item.adId);
        }
      }),
    );
  }

  const metaRows = rawMetaRows.map(mapDbMetaRow);
  const previousPeriodMetaRows = rawPrevMetaRows.map(mapDbMetaRow);
  const decisionPreviousPeriodMetaRows = rawDecisionPrevMetaRows.map(mapDbMetaRow);
  const roundHistoryMetaRows = rawRoundHistoryRows.map(mapDbMetaRow);
  const accountEarliestMetaDate =
    (earliestMetaRes.data as { date?: string } | null)?.date ?? null;

  // Build dropdown options across all period rows BEFORE narrowing entity filters
  const campOptMap = new Map<string, string>();
  const adsetOptMap = new Map<string, { id: string; name: string; campaignId: string }>();
  const adOptMap = new Map<
    string,
    { compositeKey: string; adId: string; name: string; campaignId: string; adsetId: string | null }
  >();
  for (const r of metaRows) {
    if (r.campaignId && !campOptMap.has(r.campaignId)) {
      campOptMap.set(r.campaignId, r.campaignName);
    }
    if (r.adsetId && !adsetOptMap.has(r.adsetId)) {
      adsetOptMap.set(r.adsetId, {
        id: r.adsetId,
        name: r.adsetName ?? r.adsetId,
        campaignId: r.campaignId,
      });
    }
    if (r.adId) {
      const ck = buildAdCompositeKey(user.id, r.adAccountId, r.adId);
      if (!adOptMap.has(ck)) {
        adOptMap.set(ck, {
          compositeKey: ck,
          adId: r.adId,
          name: r.adName ?? r.adId,
          campaignId: r.campaignId,
          adsetId: r.adsetId,
        });
      }
    }
  }
  const filterOptions = {
    campaigns: Array.from(campOptMap.entries()).map(([id, name]) => ({ id, name })),
    adsets: Array.from(adsetOptMap.values()),
    ads: Array.from(adOptMap.values()),
  };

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

  // Orders spanning [min(since, prevSince, decisionPrevRange.prevSince) - 1d .. until + 1d]
  const earliestOrderDate = [since, prevSince, decisionPrevRange.prevSince].sort()[0];
  const ordersSinceIso = `${addDays(earliestOrderDate, -1)}T00:00:00.000Z`;
  const ordersUntilIso = `${addDays(until, 1)}T23:59:59.999Z`;
  const curOrdersStartIso = `${addDays(since, -1)}T00:00:00.000Z`;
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
        .gte("occurred_at", curOrdersStartIso)
        .lte("occurred_at", ordersUntilIso)
        .limit(5000)
    : supabase
        .from("page_telemetry_events")
        .select(
          "session_key,page_url,page_version,utm_campaign,utm_medium,utm_content,utm_term,stage,plan_slot,occurred_at",
        )
        .eq("user_id", user.id)
        .is("dashboard_id", null)
        .gte("occurred_at", curOrdersStartIso)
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

  let rawFetchedOrders = ((ordersRes.data ?? []) as unknown as RawDbOrderRow[]).filter(
    (o) => !isSyntheticFunnelTestOrder(o),
  );

  if (rawFetchedOrders.some((o) => isSyntheticWebhookSmokeTestOrder(o))) {
    await purgeSyntheticSmokeTestOrders(supabase, user.id).catch(() => 0);
    rawFetchedOrders = rawFetchedOrders.filter(
      (o) => !isSyntheticWebhookSmokeTestOrder(o),
    );
  }

  const routingCtx = await loadOrderRoutingContext(supabase, user.id, rawFetchedOrders);
  const allScopedOrders: DiagnosticRawOrder[] = rawFetchedOrders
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

  const scopedOrders = allScopedOrders.filter(
    (o) => o.createdAt >= curOrdersStartIso && o.createdAt <= ordersUntilIso,
  );
  const prevStartIso = `${addDays(prevSince, -1)}T00:00:00.000Z`;
  const prevEndIso = `${addDays(prevUntil, 1)}T23:59:59.999Z`;
  const previousPeriodOrders = allScopedOrders.filter(
    (o) => o.createdAt >= prevStartIso && o.createdAt <= prevEndIso,
  );
  const decisionPrevStartIso = `${addDays(decisionPrevRange.prevSince, -1)}T00:00:00.000Z`;
  const decisionPrevEndIso = `${addDays(decisionPrevRange.prevUntil, 1)}T23:59:59.999Z`;
  const decisionPreviousPeriodOrders = allScopedOrders.filter(
    (o) => o.createdAt >= decisionPrevStartIso && o.createdAt <= decisionPrevEndIso,
  );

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

  const pixelList = pixelRes.data ?? [];
  const activePixels = pixelList.filter((px) => !px.status || px.status === "active");
  const icTrackingConfigured =
    activePixels.length > 0
      ? activePixels.some((px) => px.ic_enabled !== false)
      : metaRows.some((r) => (r.initiateCheckout ?? 0) > 0 && r.icMeasured !== false);

  const hotmartCommercialBlind =
    hotmartHealth.api.status === "auth_error" && hotmartHealth.webhook.status !== "healthy";
  const commercialIntegrationHealthy =
    !hotmartCommercialBlind &&
    (hotmartHealth.webhook.status === "healthy" ||
      hotmartHealth.api.status === "connected" ||
      scopedOrders.length > 0 ||
      (hotmartHealth.webhook.configured && hotmartHealth.api.status !== "auth_error"));

  const syncDates = filteredAccounts
    .map((a) => a.last_sync_at)
    .filter((d): d is string => Boolean(d))
    .sort();
  const metaLastSyncAt = syncDates[syncDates.length - 1] ?? null;

  const selectedAdKeys =
    rawFilters.anuncio !== "all"
      ? rawFilters.anuncio
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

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
    accountDeduplicatedReach: campaignScope ? null : accountDeduplicatedReach,
    metaLastSyncAt,
    activeAdAccountsCount: filteredAccounts.length,
    organizationId: user.id,
    icTrackingConfigured,
    commercialIntegrationHealthy,
    testRounds,
    selectedRoundId,
    roundHistoryMetaRows,
    accountEarliestMetaDate,
    previousPeriodMetaRows,
    previousPeriodOrders,
    decisionPreviousPeriodMetaRows,
    decisionPreviousPeriodOrders,
    decisionPreviousPeriodRange: {
      since: decisionPrevRange.prevSince,
      until: decisionPrevRange.prevUntil,
    },
    statusFilter: rawFilters.status,
    selectedCampaignId: rawFilters.campanha,
    selectedAdsetId: rawFilters.conjunto,
    selectedAdKeys,
    isPartialDay: until >= today,
    decisionBudget: liveDecisionContext?.budget ?? null,
    lastBudgetChangeAt: liveDecisionContext?.lastBudgetChangeAt ?? null,
    cooldownHistoryConfirmed: liveDecisionContext?.cooldownHistoryConfirmed ?? false,
    timezone: "America/Sao_Paulo",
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
    testRounds,
    savedPreferences,
    timezone: SAO_PAULO_TZ,
    lastActivePeriodRange,
    filterOptions,
    migration008Applied,
    migration009Applied,
    telemetryTokenId: pixelList[0]?.id ?? null,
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


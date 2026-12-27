import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveResumoFilters, type ResumoPeriod } from "@/lib/data/resumo";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import { loadDashboardMetaHierarchy } from "@/lib/meta/accounts-hierarchy";
import {
  resolveScopedMetaAccounts,
  type MetaBusinessOption,
} from "@/lib/meta/portfolio-helpers";
import {
  loadOrderRoutingContext,
  orderBelongsToDashboard,
} from "@/lib/data/order-routing";
import {
  isSyntheticWebhookSmokeTestOrder,
  purgeSyntheticSmokeTestOrders,
  repairHotmartOrdersForUser,
  rootCheckoutKey,
} from "@/lib/webhooks/normalize";
import {
  classifyOperationalStatus,
  fetchLiveMetaAccountAdsCatalog,
  isRestrictedOperationalStatus,
  mapMetaAccountStatusLabel,
  resolveAdStatusFromCatalog,
  type LiveMetaAccountAdsCatalog,
} from "@/lib/meta/ad-status";

export type MetaLevel = "accounts" | "campaigns" | "adsets" | "ads";

export type MetaRowStatus = "active" | "paused" | "with_issues";

export type MetaFilters = {
  tab: MetaLevel;
  periodo: ResumoPeriod;
  from: string;
  to: string;
  bm: string;
  conta: string;
  status: "all" | "active" | "paused" | "with_issues";
  produto: string;
  q: string;
};

export type MetaTableRow = {
  id: string;
  externalId: string;
  name: string;
  status: MetaRowStatus;
  effectiveStatus: string;
  statusLabelPtBr: string;
  accountId: string;
  externalAccountId?: string;
  accountName: string;
  campaignId: string | null;
  adsetId: string | null;
  thumbnailUrl: string | null;
  budget: number | null;
  budgetType: "CBO" | "ABO" | null;
  lastUpdatedAt: string | null;
  cardCycle: string | null;
  creditCard: string | null;
  accountStatusLabel: string | null;
  accountTotalSpent: number | null;
  sales: number;
  individualSales: number;
  cpa: number | null;
  productCosts: number;
  spend: number;
  revenue: number;
  grossRevenue: number;
  profit: number;
  roas: number | null;
  margin: number | null;
  roi: number | null;
  ic: number;
  cpi: number | null;
  cpc: number | null;
  ctr: number | null;
  cpm: number | null;
  impressions: number;
  linkClicks: number;
  pageViews: number;
  costPerPageView: number | null;
  reach: number;
  frequency: number | null;
  conversations: number;
  costPerConversation: number | null;
  bidCap: number | null;
  minSpend: number | null;
  maxSpend: number | null;
};

export type MetaTrackedAccountStatus = {
  id: string;
  externalId: string;
  name: string;
  activeAdsCount: number;
  liveConnected: boolean;
  error: string | null;
};

export type MetaPageData = {
  filters: MetaFilters;
  options: {
    businesses: MetaBusinessOption[];
    accounts: {
      id: string;
      accountId: string;
      name: string;
      businessId: string;
      businessName: string;
      selected: boolean;
    }[];
    selectedAccountId: string | null;
    selectedBusinessId: string | null;
    products: string[];
  };
  rowsByLevel: Record<MetaLevel, MetaTableRow[]>;
  lastSyncAt: string | null;
  metaConnection: {
    trackedAccounts: MetaTrackedAccountStatus[];
    unattributedSalesCount: number;
  };
};

export function resolveMetaFilters(
  raw: Record<string, string | string[] | undefined>,
): MetaFilters {
  const base = resolveResumoFilters(raw);
  const str = (k: string, fallback = "all") => {
    const v = raw[k];
    return typeof v === "string" && v.trim() ? v.trim() : fallback;
  };
  const rawTab = str("tab", "campaigns");
  const tab: MetaLevel = (
    ["accounts", "campaigns", "adsets", "ads"] as const
  ).includes(rawTab as MetaLevel)
    ? (rawTab as MetaLevel)
    : "campaigns";

  const rawStatus = str("status", "all");
  const status: MetaFilters["status"] =
    rawStatus === "active" ||
    rawStatus === "paused" ||
    rawStatus === "with_issues"
      ? rawStatus
      : "all";

  return {
    tab,
    periodo: base.periodo,
    from: base.from,
    to: base.to,
    bm: base.bm,
    conta: base.conta,
    status,
    produto: base.produto,
    q: typeof raw.q === "string" ? raw.q : "",
  };
}

function utmMatches(
  utmValue: string | null,
  entityName: string | null,
  entityId: string | null,
): boolean {
  if (!utmValue) return false;
  const parts = utmValue
    .split("|")
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const name = entityName?.trim().toLowerCase();
  const id = entityId?.trim().toLowerCase();
  return parts.some((p) => (name && p === name) || (id && p === id));
}

function isMissingColumnErr(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  const msg = (err.message ?? "").toLowerCase();
  return msg.includes("column") && msg.includes("does not exist");
}

function toMetaRowStatus(rawEffectiveStatus: string): MetaRowStatus {
  if (isRestrictedOperationalStatus(rawEffectiveStatus)) {
    return "with_issues";
  }
  return classifyOperationalStatus(rawEffectiveStatus, rawEffectiveStatus).isActive
    ? "active"
    : "paused";
}

function isArchivedOrDeleted(rawStatus: string): boolean {
  return classifyOperationalStatus(rawStatus, rawStatus).isArchived;
}

type MetricDb = {
  ad_account_id: string;
  date: string;
  campaign_id: string;
  campaign_name: string;
  adset_id: string | null;
  adset_name: string | null;
  ad_id: string | null;
  ad_name: string | null;
  status: string;
  effective_status?: string | null;
  budget: number;
  budget_type?: "CBO" | "ABO" | null;
  spend: number;
  impressions: number;
  reach?: number | null;
  link_clicks: number;
  landing_page_views: number;
  initiate_checkout?: number | null;
  add_to_cart?: number | null;
  thumbnail_url?: string | null;
  created_at: string;
};

type OrderDb = {
  external_order_id: string;
  platform: string;
  product_name: string;
  gross_amount: number;
  net_amount: number;
  utm_campaign: string | null;
  utm_medium: string | null;
  utm_content: string | null;
  utm_term?: string | null;
  sck?: string | null;
  xcod?: string | null;
  dashboard_id?: string | null;
};

type ProductCostRule = {
  value_type: "percentage" | "fixed";
  value: number;
};

function computeProductCosts(
  rules: ProductCostRule[],
  netRevenue: number,
  salesCount: number,
): number {
  let total = 0;
  for (const r of rules) {
    const val = Number(r.value ?? 0);
    if (!Number.isFinite(val) || val <= 0) continue;
    total +=
      r.value_type === "percentage" ? netRevenue * (val / 100) : val * salesCount;
  }
  return total;
}

type Accumulator = {
  id: string;
  externalId: string;
  name: string;
  status: MetaRowStatus;
  effectiveStatus: string;
  statusLabelPtBr: string;
  latestDate: string;
  accountId: string;
  externalAccountId?: string;
  accountName: string;
  campaignId: string | null;
  adsetId: string | null;
  thumbnailUrl: string | null;
  budget: number | null;
  budgetType: "CBO" | "ABO" | null;
  lastUpdatedAt: string | null;
  cardCycle: string | null;
  creditCard: string | null;
  accountStatusLabel: string | null;
  accountTotalSpent: number | null;
  spend: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  pageViews: number;
  ic: number;
  conversations: number;
  bidCap: number | null;
  minSpend: number | null;
  maxSpend: number | null;
  entityIds: Set<string>;
  entityNames: Set<string>;
};

function finalizeRow(
  acc: Accumulator,
  sales: number,
  individualSales: number,
  revenue: number,
  grossRevenue: number,
  productCosts: number,
): MetaTableRow {
  const profit = revenue - acc.spend - productCosts;
  const totalCost = acc.spend + productCosts;
  const hasTraffic = acc.impressions > 0;
  return {
    id: acc.id,
    externalId: acc.externalId,
    name: acc.name,
    status: acc.status,
    effectiveStatus: acc.effectiveStatus,
    statusLabelPtBr: acc.statusLabelPtBr,
    accountId: acc.accountId,
    externalAccountId: acc.externalAccountId,
    accountName: acc.accountName,
    campaignId: acc.campaignId,
    adsetId: acc.adsetId,
    thumbnailUrl: acc.thumbnailUrl,
    budget: acc.budget,
    budgetType: acc.budgetType,
    lastUpdatedAt: acc.lastUpdatedAt,
    cardCycle: acc.cardCycle,
    creditCard: acc.creditCard,
    accountStatusLabel: acc.accountStatusLabel,
    accountTotalSpent: acc.accountTotalSpent,
    sales,
    individualSales,
    cpa: sales > 0 ? acc.spend / sales : null,
    productCosts,
    spend: acc.spend,
    revenue,
    grossRevenue,
    profit,
    roas: acc.spend > 0 ? revenue / acc.spend : null,
    margin: revenue > 0 ? (profit / revenue) * 100 : null,
    roi: totalCost > 0 ? revenue / totalCost : null,
    ic: acc.ic,
    cpi: acc.ic > 0 ? acc.spend / acc.ic : null,
    cpc: acc.linkClicks > 0 ? acc.spend / acc.linkClicks : hasTraffic ? 0 : null,
    ctr: hasTraffic ? (acc.linkClicks / acc.impressions) * 100 : null,
    cpm: hasTraffic ? (acc.spend / acc.impressions) * 1000 : null,
    impressions: acc.impressions,
    linkClicks: acc.linkClicks,
    pageViews: acc.pageViews,
    costPerPageView: acc.pageViews > 0 ? acc.spend / acc.pageViews : null,
    reach: acc.reach,
    frequency: acc.reach > 0 ? acc.impressions / acc.reach : null,
    conversations: acc.conversations,
    costPerConversation:
      acc.conversations > 0 ? acc.spend / acc.conversations : null,
    bidCap: acc.bidCap,
    minSpend: acc.minSpend,
    maxSpend: acc.maxSpend,
  };
}

function sortRows(rows: MetaTableRow[]): MetaTableRow[] {
  const rank = (s: MetaRowStatus) =>
    s === "active" ? 0 : s === "with_issues" ? 1 : 2;
  return rows.sort((a, b) => {
    const rDiff = rank(a.status) - rank(b.status);
    if (rDiff !== 0) return rDiff;
    if (b.spend !== a.spend) return b.spend - a.spend;
    return a.name.localeCompare(b.name, "pt-BR");
  });
}

export async function getMetaPageData(
  filters: MetaFilters,
): Promise<MetaPageData> {
  const empty: MetaPageData = {
    filters,
    options: {
      businesses: [],
      accounts: [],
      selectedAccountId: null,
      selectedBusinessId: null,
      products: [],
    },
    rowsByLevel: { accounts: [], campaigns: [], adsets: [], ads: [] },
    lastSyncAt: null,
    metaConnection: {
      trackedAccounts: [],
      unattributedSalesCount: 0,
    },
  };

  if (!isSupabaseConfigured) return empty;
  const supabase = await createClient();

  const { activeDashboardId, isDefaultDashboard } =
    await resolveActiveDashboard(supabase);
  const hierarchy = await loadDashboardMetaHierarchy(
    supabase,
    activeDashboardId,
    isDefaultDashboard,
  );

  if (hierarchy.notMigrated) return empty;

  const scopedMetaRecords = resolveScopedMetaAccounts(
    hierarchy.accounts,
    filters.bm,
    filters.conta,
  );
  const accounts = scopedMetaRecords.map((a) => ({
    id: a.id,
    name: a.name,
    platform: a.platform,
    account_id: a.accountId,
    status: a.status,
    last_sync_at: a.lastSyncAt,
    access_token: a.accessToken,
  }));

  const fromIso = `${filters.from}T00:00:00-03:00`;
  const toIso = `${filters.to}T23:59:59.999-03:00`;

  const validAccountIds = accounts.map((a) => a.id);

  const loadMetrics = async () => {
    if (validAccountIds.length === 0) {
      return [] as MetricDb[];
    }
    const extRes = await supabase
      .from("meta_metrics")
      .select(
        "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,effective_status,budget,budget_type,spend,impressions,reach,link_clicks,landing_page_views,initiate_checkout,add_to_cart,thumbnail_url,created_at",
      )
      .gte("date", filters.from)
      .lte("date", filters.to)
      .in("ad_account_id", validAccountIds)
      .order("date", { ascending: true });

    if (!isMissingColumnErr(extRes.error)) {
      return (extRes.data ?? []) as unknown as MetricDb[];
    }

    const baseRes = await supabase
      .from("meta_metrics")
      .select(
        "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,link_clicks,landing_page_views,created_at",
      )
      .gte("date", filters.from)
      .lte("date", filters.to)
      .in("ad_account_id", validAccountIds)
      .order("date", { ascending: true });

    return (baseRes.data ?? []) as unknown as MetricDb[];
  };

  const liveCatalogsPromise = Promise.all(
    accounts
      .filter((a) => validAccountIds.includes(a.id))
      .map(async (a) => {
        const token = (a.access_token || process.env.META_ACCESS_TOKEN || "").trim();
        if (!token || !a.account_id || a.account_id === "csv_import") {
          return {
            id: a.id,
            externalId: a.account_id,
            name: a.name,
            catalog: null as LiveMetaAccountAdsCatalog | null,
            error: !token ? "Token Meta ausente nesta conta." : null,
          };
        }
        const cat = await fetchLiveMetaAccountAdsCatalog(a.account_id, token, {
          timeoutMs: 4500,
        }).catch((err) => ({
          fetchedOk: false,
          complete: false,
          ads: new Map(),
          adsets: new Map(),
          campaigns: new Map(),
          accountDetails: null,
          campaignDetails: new Map(),
          adsetDetails: new Map(),
          errorMessage:
            err instanceof Error ? err.message : "Erro ao consultar Meta Graph API.",
        } satisfies LiveMetaAccountAdsCatalog));
        return {
          id: a.id,
          externalId: a.account_id,
          name: a.name,
          catalog: cat.fetchedOk ? cat : null,
          error: cat.fetchedOk ? null : (cat.errorMessage ?? null),
        };
      }),
  );

  const buildOrdersQuery = (withDashboardCol: boolean) => {
    const cols = withDashboardCol
      ? "external_order_id,platform,product_name,gross_amount,net_amount,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,dashboard_id"
      : "external_order_id,platform,product_name,gross_amount,net_amount,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod";
    let q = supabase
      .from("sales_orders")
      .select(cols)
      .eq("status", "approved")
      .gte("created_at", fromIso)
      .lte("created_at", toIso);
    if (filters.produto !== "all") {
      q = q.eq("product_name", filters.produto);
    }
    return q;
  };

  const productCostRulesPromise = supabase
    .from("taxes_expenses")
    .select("value_type,value")
    .eq("active", true)
    .eq("type", "product_cost");

  const [metrics, initialOrdersRes, liveCatalogEntries, productCostsRes] =
    await Promise.all([
      loadMetrics(),
      buildOrdersQuery(true),
      liveCatalogsPromise,
      productCostRulesPromise,
    ]);

  const productCostRules: ProductCostRule[] = productCostsRes.error
    ? []
    : ((productCostsRes.data ?? []) as ProductCostRule[]);

  const liveCatalogByAccId = new Map<string, LiveMetaAccountAdsCatalog>();
  const trackedAccounts: MetaTrackedAccountStatus[] = [];
  for (const entry of liveCatalogEntries) {
    let activeAdsCount = 0;
    if (entry.catalog) {
      liveCatalogByAccId.set(entry.id, entry.catalog);
      for (const ad of entry.catalog.ads.values()) {
        if (ad.effective_status === "ACTIVE") activeAdsCount += 1;
      }
    }
    trackedAccounts.push({
      id: entry.id,
      externalId: entry.externalId,
      name: entry.name,
      activeAdsCount,
      liveConnected: Boolean(entry.catalog?.fetchedOk),
      error: entry.error,
    });
  }

  let ordersRes = initialOrdersRes;
  let hasOrdersDashboardCol = true;
  if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
    hasOrdersDashboardCol = false;
    ordersRes = await buildOrdersQuery(false);
  }

  let rawOrders = (ordersRes.data ?? []) as unknown as OrderDb[];

  if (rawOrders.some((o) => isSyntheticWebhookSmokeTestOrder(o))) {
    await purgeSyntheticSmokeTestOrders(supabase).catch(() => 0);
    rawOrders = rawOrders.filter((o) => !isSyntheticWebhookSmokeTestOrder(o));
  }

  const hasSuspectHotmartOrder = rawOrders.some(
    (o) =>
      o.platform === "hotmart" &&
      Number(o.gross_amount ?? 0) > 0 &&
      Number(o.net_amount ?? 0) > 0 &&
      Number(o.net_amount ?? 0) <= Number(o.gross_amount ?? 0) * 0.45,
  );
  if (hasSuspectHotmartOrder) {
    const fixed = await repairHotmartOrdersForUser(supabase);
    if (fixed > 0) {
      const refreshed = await buildOrdersQuery(hasOrdersDashboardCol);
      if (refreshed.data) {
        rawOrders = refreshed.data as unknown as OrderDb[];
      }
    }
  }

  const routingCtx = await loadOrderRoutingContext(supabase, undefined, rawOrders);
  const orders = rawOrders.filter((o) =>
    orderBelongsToDashboard(o, activeDashboardId, isDefaultDashboard, routingCtx),
  );

  const products = Array.from(
    new Set(orders.map((o) => o.product_name).filter(Boolean)),
  ).sort();

  const accountMapMeta = new Map(accounts.map((a) => [a.id, a]));
  const accMap = new Map<string, Accumulator>();
  const campMap = new Map<string, Accumulator>();
  const adsetMap = new Map<string, Accumulator>();
  const adMap = new Map<string, Accumulator>();

  // 1) Seed accounts (with live Graph API account details when available)
  for (const a of accounts) {
    if (filters.conta !== "all" && a.id !== filters.conta) continue;
    const liveAcc = liveCatalogByAccId.get(a.id)?.accountDetails;
    const accStatusInfo = liveAcc
      ? mapMetaAccountStatusLabel(liveAcc.account_status)
      : {
          label: a.status === "paused" ? "Pausada" : "Ativa",
          isRestricted: false,
          isActive: a.status !== "paused",
        };
    const rowStatus: MetaRowStatus = accStatusInfo.isRestricted
      ? "with_issues"
      : accStatusInfo.isActive
        ? "active"
        : "paused";
    accMap.set(a.id, {
      id: a.id,
      externalId: a.account_id,
      name: liveAcc?.name || a.name,
      status: rowStatus,
      effectiveStatus: rowStatus === "active" ? "ACTIVE" : rowStatus === "with_issues" ? "WITH_ISSUES" : "PAUSED",
      statusLabelPtBr: accStatusInfo.label,
      latestDate: "",
      accountId: a.id,
      externalAccountId: a.account_id,
      accountName: liveAcc?.name || a.name,
      campaignId: null,
      adsetId: null,
      thumbnailUrl: null,
      budget: null,
      budgetType: null,
      lastUpdatedAt: a.last_sync_at,
      cardCycle: null,
      creditCard: liveAcc?.funding_source_display ?? null,
      accountStatusLabel: accStatusInfo.label,
      accountTotalSpent: liveAcc?.amount_spent ?? null,
      spend: 0,
      impressions: 0,
      reach: 0,
      linkClicks: 0,
      pageViews: 0,
      ic: 0,
      conversations: 0,
      bidCap: null,
      minSpend: null,
      maxSpend: liveAcc?.spend_cap ?? null,
      entityIds: new Set(),
      entityNames: new Set(),
    });
  }

  // 2) Seed live zero-spend campaigns, adsets, and ads directly from Meta Graph API catalog
  for (const a of accounts) {
    if (filters.conta !== "all" && a.id !== filters.conta) continue;
    const catalog = liveCatalogByAccId.get(a.id);
    if (!catalog) continue;

    const accEntry = accMap.get(a.id);
    const accDisplayName = accEntry?.name ?? a.name;

    if (catalog.campaignDetails) {
      for (const c of catalog.campaignDetails.values()) {
        if (isArchivedOrDeleted(c.effective_status)) continue;
        const cls = classifyOperationalStatus(c.effective_status, c.effective_status);
        const key = c.id;
        if (!campMap.has(key)) {
          campMap.set(key, {
            id: key,
            externalId: c.id,
            name: c.name || c.id,
            status: toMetaRowStatus(c.effective_status),
            effectiveStatus: cls.effectiveStatus,
            statusLabelPtBr: cls.labelPtBr,
            latestDate: "",
            accountId: a.id,
            externalAccountId: a.account_id,
            accountName: accDisplayName,
            campaignId: c.id,
            adsetId: null,
            thumbnailUrl: null,
            budget: c.budget > 0 ? c.budget : null,
            budgetType: c.budget_type,
            lastUpdatedAt: c.updated_time ?? a.last_sync_at,
            cardCycle: null,
            creditCard: null,
            accountStatusLabel: accEntry?.accountStatusLabel ?? null,
            accountTotalSpent: null,
            spend: 0,
            impressions: 0,
            reach: 0,
            linkClicks: 0,
            pageViews: 0,
            ic: 0,
            conversations: 0,
            bidCap: null,
            minSpend: null,
            maxSpend: c.max_spend,
            entityIds: new Set([c.id]),
            entityNames: new Set([c.name || c.id]),
          });
        }
        accEntry?.entityIds.add(c.id);
        accEntry?.entityNames.add(c.name || c.id);
      }
    }

    if (catalog.adsetDetails) {
      for (const adset of catalog.adsetDetails.values()) {
        if (isArchivedOrDeleted(adset.effective_status)) continue;
        const cls = classifyOperationalStatus(
          adset.effective_status,
          adset.effective_status,
        );
        const key = adset.id;
        if (!adsetMap.has(key)) {
          adsetMap.set(key, {
            id: key,
            externalId: adset.id,
            name: adset.name || adset.id,
            status: toMetaRowStatus(adset.effective_status),
            effectiveStatus: cls.effectiveStatus,
            statusLabelPtBr: cls.labelPtBr,
            latestDate: "",
            accountId: a.id,
            externalAccountId: a.account_id,
            accountName: accDisplayName,
            campaignId: adset.campaign_id,
            adsetId: adset.id,
            thumbnailUrl: null,
            budget: adset.budget > 0 ? adset.budget : null,
            budgetType: adset.budget > 0 ? "ABO" : null,
            lastUpdatedAt: adset.updated_time ?? a.last_sync_at,
            cardCycle: null,
            creditCard: null,
            accountStatusLabel: accEntry?.accountStatusLabel ?? null,
            accountTotalSpent: null,
            spend: 0,
            impressions: 0,
            reach: 0,
            linkClicks: 0,
            pageViews: 0,
            ic: 0,
            conversations: 0,
            bidCap: adset.bid_cap,
            minSpend: adset.min_spend,
            maxSpend: adset.max_spend,
            entityIds: new Set([adset.id]),
            entityNames: new Set([adset.name || adset.id]),
          });
        }
      }
    }

    for (const [adId, adMeta] of catalog.ads.entries()) {
      if (isArchivedOrDeleted(adMeta.effective_status)) continue;
      const cls = classifyOperationalStatus(
        adMeta.effective_status,
        adMeta.effective_status,
      );
      if (!adMap.has(adId)) {
        adMap.set(adId, {
          id: adId,
          externalId: adId,
          name: adMeta.name || adId,
          status: toMetaRowStatus(adMeta.effective_status),
          effectiveStatus: cls.effectiveStatus,
          statusLabelPtBr: cls.labelPtBr,
          latestDate: "",
          accountId: a.id,
          externalAccountId: a.account_id,
          accountName: accDisplayName,
          campaignId: adMeta.campaign_id,
          adsetId: adMeta.adset_id,
          thumbnailUrl: adMeta.thumbnail_url,
          budget: adMeta.budget > 0 ? adMeta.budget : null,
          budgetType: adMeta.budget_type,
          lastUpdatedAt: adMeta.updated_time ?? a.last_sync_at,
          cardCycle: null,
          creditCard: null,
          accountStatusLabel: accEntry?.accountStatusLabel ?? null,
          accountTotalSpent: null,
          spend: 0,
          impressions: 0,
          reach: 0,
          linkClicks: 0,
          pageViews: 0,
          ic: 0,
          conversations: 0,
          bidCap: adMeta.bid_cap ?? null,
          minSpend: adMeta.min_spend ?? null,
          maxSpend: adMeta.max_spend ?? null,
          entityIds: new Set([adId]),
          entityNames: new Set([adMeta.name || adId]),
        });
      }
    }
  }

  // 3) Overlay insights from `meta_metrics`
  const addToMap = (
    map: Map<string, Accumulator>,
    key: string,
    externalId: string,
    name: string,
    m: MetricDb,
    resolvedStatus: string,
    extra: {
      campaignId: string | null;
      adsetId: string | null;
      thumbnailUrl?: string | null;
      budget?: number | null;
      budgetType?: "CBO" | "ABO" | null;
      bidCap?: number | null;
      minSpend?: number | null;
      maxSpend?: number | null;
    },
  ) => {
    const cls = classifyOperationalStatus(resolvedStatus, resolvedStatus);
    const rowStatus = toMetaRowStatus(resolvedStatus);
    const existing = map.get(key);
    const accInfo = accountMapMeta.get(m.ad_account_id);
    const updated = accInfo?.last_sync_at ?? m.created_at;
    const spend = Number(m.spend ?? 0);
    const impressions = Number(m.impressions ?? 0);
    const reach = Number(m.reach ?? 0);
    const linkClicks = Number(m.link_clicks ?? 0);
    const pageViews = Number(m.landing_page_views ?? 0);
    const ic = Number(m.initiate_checkout ?? 0);
    const metricBudget = Number(m.budget ?? 0);
    const resolvedBudget =
      extra.budget && extra.budget > 0
        ? extra.budget
        : metricBudget > 0
          ? metricBudget
          : null;

    if (!existing) {
      map.set(key, {
        id: key,
        externalId,
        name,
        status: rowStatus,
        effectiveStatus: cls.effectiveStatus,
        statusLabelPtBr: cls.labelPtBr,
        latestDate: m.date,
        accountId: m.ad_account_id,
        externalAccountId: accInfo?.account_id,
        accountName: accInfo?.name ?? "Conta Meta",
        campaignId: extra.campaignId,
        adsetId: extra.adsetId,
        thumbnailUrl: extra.thumbnailUrl ?? m.thumbnail_url ?? null,
        budget: resolvedBudget,
        budgetType: extra.budgetType ?? m.budget_type ?? null,
        lastUpdatedAt: updated,
        cardCycle: null,
        creditCard: null,
        accountStatusLabel: null,
        accountTotalSpent: null,
        spend,
        impressions,
        reach,
        linkClicks,
        pageViews,
        ic,
        conversations: 0,
        bidCap: extra.bidCap ?? null,
        minSpend: extra.minSpend ?? null,
        maxSpend: extra.maxSpend ?? null,
        entityIds: new Set([externalId]),
        entityNames: new Set([name]),
      });
    } else {
      existing.spend += spend;
      existing.impressions += impressions;
      existing.reach += reach;
      existing.linkClicks += linkClicks;
      existing.pageViews += pageViews;
      existing.ic += ic;
      existing.entityIds.add(externalId);
      existing.entityNames.add(name);
      if (resolvedBudget !== null && (existing.budget === null || resolvedBudget > existing.budget)) {
        existing.budget = resolvedBudget;
      }
      if (!existing.thumbnailUrl && (extra.thumbnailUrl || m.thumbnail_url)) {
        existing.thumbnailUrl = extra.thumbnailUrl ?? m.thumbnail_url ?? null;
      }
      if (m.date >= existing.latestDate) {
        existing.latestDate = m.date;
        if (!liveCatalogByAccId.has(m.ad_account_id)) {
          existing.status = rowStatus;
          existing.effectiveStatus = cls.effectiveStatus;
          existing.statusLabelPtBr = cls.labelPtBr;
        }
      }
    }
  };

  for (const m of metrics) {
    const catalog = liveCatalogByAccId.get(m.ad_account_id);
    const accEntry = accMap.get(m.ad_account_id);
    if (accEntry) {
      accEntry.spend += Number(m.spend ?? 0);
      accEntry.impressions += Number(m.impressions ?? 0);
      accEntry.reach += Number(m.reach ?? 0);
      accEntry.linkClicks += Number(m.link_clicks ?? 0);
      accEntry.pageViews += Number(m.landing_page_views ?? 0);
      accEntry.ic += Number(m.initiate_checkout ?? 0);
      accEntry.entityIds.add(m.campaign_id);
      accEntry.entityNames.add(m.campaign_name);
    }

    const campDetail = catalog?.campaignDetails?.get(m.campaign_id);
    const campStatus =
      campDetail?.effective_status ??
      catalog?.campaigns.get(m.campaign_id) ??
      m.effective_status ??
      m.status;
    addToMap(campMap, m.campaign_id, m.campaign_id, m.campaign_name, m, campStatus, {
      campaignId: m.campaign_id,
      adsetId: null,
      budget: campDetail && campDetail.budget > 0 ? campDetail.budget : null,
      budgetType: campDetail?.budget_type ?? null,
      maxSpend: campDetail?.max_spend ?? null,
    });

    if (m.adset_id || m.adset_name) {
      const id = m.adset_id || m.adset_name || "adset";
      const adsetDetail = m.adset_id ? catalog?.adsetDetails?.get(m.adset_id) : undefined;
      const adsetStatus =
        adsetDetail?.effective_status ??
        (m.adset_id ? catalog?.adsets.get(m.adset_id) : undefined) ??
        m.effective_status ??
        m.status;
      addToMap(adsetMap, id, id, m.adset_name || id, m, adsetStatus, {
        campaignId: m.campaign_id,
        adsetId: id,
        budget: adsetDetail && adsetDetail.budget > 0 ? adsetDetail.budget : null,
        budgetType: adsetDetail && adsetDetail.budget > 0 ? "ABO" : null,
        bidCap: adsetDetail?.bid_cap ?? null,
        minSpend: adsetDetail?.min_spend ?? null,
        maxSpend: adsetDetail?.max_spend ?? null,
      });
    }

    if (m.ad_id || m.ad_name) {
      const id = m.ad_id || m.ad_name || "ad";
      const adDetail = m.ad_id ? catalog?.ads.get(m.ad_id) : undefined;
      const adStatus = resolveAdStatusFromCatalog(
        m.ad_id,
        catalog,
        m.effective_status,
        m.status,
      );
      addToMap(adMap, id, id, m.ad_name || id, m, adStatus, {
        campaignId: m.campaign_id,
        adsetId: m.adset_id,
        thumbnailUrl: adDetail?.thumbnail_url ?? m.thumbnail_url ?? null,
        budget: adDetail && adDetail.budget > 0 ? adDetail.budget : null,
        budgetType: adDetail?.budget_type ?? null,
        bidCap: adDetail?.bid_cap ?? null,
        minSpend: adDetail?.min_spend ?? null,
        maxSpend: adDetail?.max_spend ?? null,
      });
    }
  }

  // 4) Attach approved Hotmart/sales orders by UTM
  const attributedCheckouts = new Set<string>();
  const allCheckouts = new Set<string>();

  for (const o of orders) {
    allCheckouts.add(rootCheckoutKey(o.platform, o.external_order_id));
  }

  const attachOrders = (
    map: Map<string, Accumulator>,
    utmField: "utm_campaign" | "utm_medium" | "utm_content",
  ): MetaTableRow[] =>
    Array.from(map.values()).map((item) => {
      const matchedCheckouts = new Set<string>();
      let individualSales = 0;
      let revenue = 0;
      let grossRevenue = 0;
      for (const o of orders) {
        if (utmMatches(o[utmField], item.name, item.externalId)) {
          const rootKey = rootCheckoutKey(o.platform, o.external_order_id);
          matchedCheckouts.add(rootKey);
          attributedCheckouts.add(rootKey);
          individualSales += 1;
          revenue += Number(o.net_amount ?? 0);
          grossRevenue += Number(o.gross_amount ?? 0);
        }
      }
      const salesCount = matchedCheckouts.size;
      const productCosts = computeProductCosts(
        productCostRules,
        revenue,
        salesCount,
      );
      return finalizeRow(
        item,
        salesCount,
        individualSales,
        revenue,
        grossRevenue,
        productCosts,
      );
    });

  const accountRows: MetaTableRow[] = Array.from(accMap.values()).map((acc) => {
    const matchedCheckouts = new Set<string>();
    let individualSales = 0;
    let revenue = 0;
    let grossRevenue = 0;
    for (const o of orders) {
      const matched =
        Array.from(acc.entityNames).some((name) =>
          utmMatches(o.utm_campaign, name, null),
        ) ||
        Array.from(acc.entityIds).some((id) =>
          utmMatches(o.utm_campaign, null, id),
        );
      if (matched) {
        const rootKey = rootCheckoutKey(o.platform, o.external_order_id);
        matchedCheckouts.add(rootKey);
        attributedCheckouts.add(rootKey);
        individualSales += 1;
        revenue += Number(o.net_amount ?? 0);
        grossRevenue += Number(o.gross_amount ?? 0);
      }
    }
    const salesCount = matchedCheckouts.size;
    const productCosts = computeProductCosts(productCostRules, revenue, salesCount);
    return finalizeRow(
      acc,
      salesCount,
      individualSales,
      revenue,
      grossRevenue,
      productCosts,
    );
  });

  const campaignRows = attachOrders(campMap, "utm_campaign");
  const adsetRows = attachOrders(adsetMap, "utm_medium");
  const adRows = attachOrders(adMap, "utm_content");

  const unattributedSalesCount = Math.max(
    0,
    allCheckouts.size - attributedCheckouts.size,
  );

  const filterList = (rows: MetaTableRow[]) =>
    sortRows(
      rows.filter((r) => {
        if (filters.status !== "all" && r.status !== filters.status) return false;
        if (
          filters.q &&
          !r.name.toLowerCase().includes(filters.q.toLowerCase()) &&
          !r.externalId.toLowerCase().includes(filters.q.toLowerCase())
        ) {
          return false;
        }
        return true;
      }),
    );

  const latestSync =
    accounts
      .map((a) => a.last_sync_at)
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() ?? null;

  return {
    filters,
    options: {
      businesses: hierarchy.businesses,
      accounts: hierarchy.accounts.map((a) => ({
        id: a.id,
        accountId: a.accountId,
        name: a.name,
        businessId: a.businessId,
        businessName: a.businessName,
        selected: a.selected,
      })),
      selectedAccountId: hierarchy.selectedAccountId,
      selectedBusinessId: hierarchy.selectedBusinessId,
      products,
    },
    rowsByLevel: {
      accounts: filterList(accountRows),
      campaigns: filterList(campaignRows),
      adsets: filterList(adsetRows),
      ads: filterList(adRows),
    },
    lastSyncAt: latestSync,
    metaConnection: {
      trackedAccounts,
      unattributedSalesCount,
    },
  };
}

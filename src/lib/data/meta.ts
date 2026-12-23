import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveResumoFilters, type ResumoPeriod } from "@/lib/data/resumo";
import {
  loadDashboardAdAccounts,
  resolveActiveDashboard,
} from "@/lib/data/active-dashboard";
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
  resolveAdStatusFromCatalog,
  type LiveMetaAccountAdsCatalog,
} from "@/lib/meta/ad-status";

export type MetaLevel = "accounts" | "campaigns" | "adsets" | "ads";

export type MetaFilters = {
  tab: MetaLevel;
  periodo: ResumoPeriod;
  from: string;
  to: string;
  conta: string;
  status: "all" | "active" | "paused";
  produto: string;
  q: string;
};

export type MetaTableRow = {
  id: string;
  externalId: string;
  name: string;
  status: "active" | "paused";
  budget: number;
  lastUpdatedAt: string | null;
  sales: number;
  cpa: number;
  spend: number;
  revenue: number;
  profit: number;
  roas: number;
  impressions: number;
  cpm: number;
  linkClicks: number;
  ctr: number;
  cpc: number;
  pageViews: number;
  costPerPageView: number;
};

export type MetaPageData = {
  filters: MetaFilters;
  options: {
    accounts: { id: string; name: string }[];
    products: string[];
  };
  rowsByLevel: Record<MetaLevel, MetaTableRow[]>;
  lastSyncAt: string | null;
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
    rawStatus === "active" || rawStatus === "paused" ? rawStatus : "all";

  return {
    tab,
    periodo: base.periodo,
    from: base.from,
    to: base.to,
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
  budget: number;
  spend: number;
  impressions: number;
  link_clicks: number;
  landing_page_views: number;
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

const safeDiv = (a: number, b: number) => (b === 0 ? 0 : a / b);

function finalizeRow(acc: {
  id: string;
  externalId: string;
  name: string;
  status: "active" | "paused";
  budget: number;
  lastUpdatedAt: string | null;
  spend: number;
  impressions: number;
  linkClicks: number;
  pageViews: number;
  sales: number;
  revenue: number;
}): MetaTableRow {
  const profit = acc.revenue - acc.spend;
  return {
    ...acc,
    cpa: safeDiv(acc.spend, acc.sales),
    profit,
    roas: safeDiv(acc.revenue, acc.spend),
    cpm: safeDiv(acc.spend, acc.impressions) * 1000,
    ctr: safeDiv(acc.linkClicks, acc.impressions) * 100,
    cpc: safeDiv(acc.spend, acc.linkClicks),
    costPerPageView: safeDiv(acc.spend, acc.pageViews),
  };
}

export async function getMetaPageData(
  filters: MetaFilters,
): Promise<MetaPageData> {
  const empty: MetaPageData = {
    filters,
    options: { accounts: [], products: [] },
    rowsByLevel: { accounts: [], campaigns: [], adsets: [], ads: [] },
    lastSyncAt: null,
  };

  if (!isSupabaseConfigured) return empty;
  const supabase = await createClient();

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(supabase);
  const { accounts: dashboardAccounts, notMigrated } = await loadDashboardAdAccounts(
    supabase,
    activeDashboardId,
    isDefaultDashboard,
  );

  if (notMigrated) return empty;
  const accounts = dashboardAccounts.filter((a) => a.platform === "meta");

  const fromIso = `${filters.from}T00:00:00-03:00`;
  const toIso = `${filters.to}T23:59:59.999-03:00`;

  const validAccountIds = accounts
    .filter((a) => filters.conta === "all" || a.id === filters.conta)
    .map((a) => a.id);

  const metricsPromise =
    validAccountIds.length === 0
      ? Promise.resolve({ data: [] as MetricDb[], error: null })
      : supabase
          .from("meta_metrics")
          .select(
            "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,link_clicks,landing_page_views,created_at",
          )
          .gte("date", filters.from)
          .lte("date", filters.to)
          .in("ad_account_id", validAccountIds)
          .order("date", { ascending: true });

  const liveCatalogsPromise = Promise.all(
    accounts
      .filter((a) => validAccountIds.includes(a.id))
      .map(async (a) => {
        const token = (a.access_token || process.env.META_ACCESS_TOKEN || "").trim();
        if (!token || !a.account_id || a.account_id === "csv_import") return null;
        const cat = await fetchLiveMetaAccountAdsCatalog(a.account_id, token, {
          timeoutMs: 3500,
        }).catch(() => null);
        return cat && cat.fetchedOk ? { id: a.id, catalog: cat } : null;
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

  const [metricsRes, initialOrdersRes, liveCatalogEntries] = await Promise.all([
    metricsPromise,
    buildOrdersQuery(true),
    liveCatalogsPromise,
  ]);

  const liveCatalogByAccId = new Map<string, LiveMetaAccountAdsCatalog>();
  for (const entry of liveCatalogEntries) {
    if (entry) liveCatalogByAccId.set(entry.id, entry.catalog);
  }

  let ordersRes = initialOrdersRes;
  let hasOrdersDashboardCol = true;
  if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
    hasOrdersDashboardCol = false;
    ordersRes = await buildOrdersQuery(false);
  }

  const metrics = (metricsRes.data ?? []) as MetricDb[];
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

  const accountSyncMap = new Map(
    accounts.map((a) => [a.id, a.last_sync_at]),
  );

  type Accumulator = {
    id: string;
    externalId: string;
    name: string;
    status: "active" | "paused";
    latestDate: string;
    budget: number;
    lastUpdatedAt: string | null;
    spend: number;
    impressions: number;
    linkClicks: number;
    pageViews: number;
    entityIds: Set<string>;
    entityNames: Set<string>;
    accountId: string;
  };

  const accMap = new Map<string, Accumulator>();
  const campMap = new Map<string, Accumulator>();
  const adsetMap = new Map<string, Accumulator>();
  const adMap = new Map<string, Accumulator>();

  for (const a of accounts) {
    if (filters.conta !== "all" && a.id !== filters.conta) continue;
    accMap.set(a.id, {
      id: a.id,
      externalId: a.account_id,
      name: a.name,
      status: a.status === "paused" ? "paused" : "active",
      latestDate: "",
      budget: 0,
      lastUpdatedAt: a.last_sync_at,
      spend: 0,
      impressions: 0,
      linkClicks: 0,
      pageViews: 0,
      entityIds: new Set(),
      entityNames: new Set(),
      accountId: a.id,
    });
  }

  const addToMap = (
    map: Map<string, Accumulator>,
    key: string,
    externalId: string,
    name: string,
    m: MetricDb,
    resolvedStatus: string,
  ) => {
    const isActive = classifyOperationalStatus(
      resolvedStatus,
      resolvedStatus,
    ).isActive;
    const existing = map.get(key);
    const updated = accountSyncMap.get(m.ad_account_id) ?? m.created_at;
    if (!existing) {
      map.set(key, {
        id: key,
        externalId,
        name,
        status: isActive ? "active" : "paused",
        latestDate: m.date,
        budget: Number(m.budget ?? 0),
        lastUpdatedAt: updated,
        spend: Number(m.spend ?? 0),
        impressions: Number(m.impressions ?? 0),
        linkClicks: Number(m.link_clicks ?? 0),
        pageViews: Number(m.landing_page_views ?? 0),
        entityIds: new Set([externalId]),
        entityNames: new Set([name]),
        accountId: m.ad_account_id,
      });
    } else {
      existing.spend += Number(m.spend ?? 0);
      existing.impressions += Number(m.impressions ?? 0);
      existing.linkClicks += Number(m.link_clicks ?? 0);
      existing.pageViews += Number(m.landing_page_views ?? 0);
      if (Number(m.budget ?? 0) > existing.budget) {
        existing.budget = Number(m.budget ?? 0);
      }
      if (m.date >= existing.latestDate) {
        existing.status = isActive ? "active" : "paused";
        existing.latestDate = m.date;
      }
    }
  };

  for (const m of metrics) {
    const catalog = liveCatalogByAccId.get(m.ad_account_id);
    const accEntry = accMap.get(m.ad_account_id);
    if (accEntry) {
      accEntry.spend += Number(m.spend ?? 0);
      accEntry.impressions += Number(m.impressions ?? 0);
      accEntry.linkClicks += Number(m.link_clicks ?? 0);
      accEntry.pageViews += Number(m.landing_page_views ?? 0);
      accEntry.entityIds.add(m.campaign_id);
      accEntry.entityNames.add(m.campaign_name);
    }

    const campStatus = catalog?.campaigns.get(m.campaign_id) ?? m.status;
    addToMap(campMap, m.campaign_id, m.campaign_id, m.campaign_name, m, campStatus);

    if (m.adset_id || m.adset_name) {
      const id = m.adset_id || m.adset_name || "adset";
      const adsetStatus =
        (m.adset_id ? catalog?.adsets.get(m.adset_id) : undefined) ?? m.status;
      addToMap(adsetMap, id, id, m.adset_name || id, m, adsetStatus);
    }

    if (m.ad_id || m.ad_name) {
      const id = m.ad_id || m.ad_name || "ad";
      const adStatus = resolveAdStatusFromCatalog(m.ad_id, catalog, null, m.status);
      addToMap(adMap, id, id, m.ad_name || id, m, adStatus);
    }
  }

  const attachOrders = (
    map: Map<string, Accumulator>,
    utmField: "utm_campaign" | "utm_medium" | "utm_content",
  ): MetaTableRow[] =>
    Array.from(map.values()).map((item) => {
      const matchedCheckouts = new Set<string>();
      let revenue = 0;
      for (const o of orders) {
        if (utmMatches(o[utmField], item.name, item.externalId)) {
          matchedCheckouts.add(rootCheckoutKey(o.platform, o.external_order_id));
          revenue += Number(o.net_amount ?? 0);
        }
      }
      return finalizeRow({ ...item, sales: matchedCheckouts.size, revenue });
    });

  const accountRows: MetaTableRow[] = Array.from(accMap.values()).map((acc) => {
    const matchedCheckouts = new Set<string>();
    let revenue = 0;
    for (const o of orders) {
      const matched =
        Array.from(acc.entityNames).some((name) =>
          utmMatches(o.utm_campaign, name, null),
        ) ||
        Array.from(acc.entityIds).some((id) =>
          utmMatches(o.utm_campaign, null, id),
        );
      if (matched) {
        matchedCheckouts.add(rootCheckoutKey(o.platform, o.external_order_id));
        revenue += Number(o.net_amount ?? 0);
      }
    }
    return finalizeRow({ ...acc, sales: matchedCheckouts.size, revenue });
  });

  const filterList = (rows: MetaTableRow[]) =>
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
    });

  const latestSync =
    accounts
      .map((a) => a.last_sync_at)
      .filter((v): v is string => Boolean(v))
      .sort()
      .pop() ?? null;

  return {
    filters,
    options: {
      accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
      products,
    },
    rowsByLevel: {
      accounts: filterList(accountRows),
      campaigns: filterList(attachOrders(campMap, "utm_campaign")),
      adsets: filterList(attachOrders(adsetMap, "utm_medium")),
      ads: filterList(attachOrders(adMap, "utm_content")),
    },
    lastSyncAt: latestSync,
  };
}

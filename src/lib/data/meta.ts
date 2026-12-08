import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveResumoFilters, type ResumoPeriod } from "@/lib/data/resumo";
import {
  loadDashboardAdAccounts,
  resolveActiveDashboard,
} from "@/lib/data/active-dashboard";
import { extractTestShortId } from "@/lib/tracking/sck";
import {
  repairHotmartOrdersForUser,
  rootCheckoutKey,
} from "@/lib/webhooks/normalize";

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
          .in("ad_account_id", validAccountIds);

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

  const [metricsRes, initialOrdersRes, webhooksRes, testsRes] = await Promise.all([
    metricsPromise,
    buildOrdersQuery(true),
    supabase.from("webhooks_config").select("platform,dashboard_id"),
    supabase
      .from("tracking_tests")
      .select("id,details")
      .order("created_at", { ascending: false })
      .limit(60),
  ]);

  let ordersRes = initialOrdersRes;
  let hasOrdersDashboardCol = true;
  if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
    hasOrdersDashboardCol = false;
    ordersRes = await buildOrdersQuery(false);
  }

  const metrics = (metricsRes.data ?? []) as MetricDb[];
  let rawOrders = (ordersRes.data ?? []) as unknown as OrderDb[];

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

  const webhookRows = (webhooksRes.data ?? []) as {
    platform: string;
    dashboard_id?: string | null;
  }[];
  const hasAnyDashboardWebhooks = webhookRows.some((w) => Boolean(w.dashboard_id));
  const platformsOnActive = new Set(
    webhookRows
      .filter(
        (w) =>
          w.dashboard_id === activeDashboardId ||
          (isDefaultDashboard && !w.dashboard_id),
      )
      .map((w) => w.platform),
  );
  const platformsOnOthers = new Set(
    webhookRows
      .filter((w) => w.dashboard_id && w.dashboard_id !== activeDashboardId)
      .map((w) => w.platform),
  );

  const testDashboardByShortId = new Map<string, string>();
  for (const t of testsRes.data ?? []) {
    const det = (t.details ?? {}) as Record<string, unknown>;
    if (typeof det.dashboard_id === "string" && det.dashboard_id) {
      testDashboardByShortId.set(String(t.id).slice(0, 8).toLowerCase(), det.dashboard_id);
    }
  }

  const orders = rawOrders.filter((o) => {
    if (!activeDashboardId) return true;
    if (o.dashboard_id) {
      return o.dashboard_id === activeDashboardId;
    }
    const shortId = extractTestShortId(o.utm_term, o.sck, o.xcod);
    if (shortId && testDashboardByShortId.has(shortId)) {
      return testDashboardByShortId.get(shortId) === activeDashboardId;
    }
    if (hasAnyDashboardWebhooks) {
      if (!platformsOnActive.has(o.platform) && platformsOnOthers.has(o.platform)) {
        return false;
      }
    }
    return true;
  });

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
  ) => {
    const isPaused = m.status?.toUpperCase() === "PAUSED";
    const existing = map.get(key);
    const updated = accountSyncMap.get(m.ad_account_id) ?? m.created_at;
    if (!existing) {
      map.set(key, {
        id: key,
        externalId,
        name,
        status: isPaused ? "paused" : "active",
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
      if (!isPaused) existing.status = "active";
    }
  };

  for (const m of metrics) {
    const accEntry = accMap.get(m.ad_account_id);
    if (accEntry) {
      accEntry.spend += Number(m.spend ?? 0);
      accEntry.impressions += Number(m.impressions ?? 0);
      accEntry.linkClicks += Number(m.link_clicks ?? 0);
      accEntry.pageViews += Number(m.landing_page_views ?? 0);
      accEntry.entityIds.add(m.campaign_id);
      accEntry.entityNames.add(m.campaign_name);
    }

    addToMap(campMap, m.campaign_id, m.campaign_id, m.campaign_name, m);

    if (m.adset_id || m.adset_name) {
      const id = m.adset_id || m.adset_name || "adset";
      addToMap(adsetMap, id, id, m.adset_name || id, m);
    }

    if (m.ad_id || m.ad_name) {
      const id = m.ad_id || m.ad_name || "ad";
      addToMap(adMap, id, id, m.ad_name || id, m);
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

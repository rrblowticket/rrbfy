import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveResumoFilters, type ResumoPeriod } from "@/lib/data/resumo";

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

/**
 * Matches an order UTM value (which may be "Name|ID", "Name", or "ID")
 * against a Meta entity's name and external ID.
 */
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

type AccountDb = {
  id: string;
  account_id: string;
  name: string;
  status: string;
  last_sync_at: string | null;
};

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
  product_name: string;
  net_amount: number;
  utm_campaign: string | null;
  utm_medium: string | null;
  utm_content: string | null;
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

  const { data: accountsRaw, error: accErr } = await supabase
    .from("ad_accounts")
    .select("id,account_id,name,status,last_sync_at")
    .eq("platform", "meta")
    .order("name", { ascending: true });

  if (accErr || !accountsRaw) return empty;
  const accounts = accountsRaw as AccountDb[];

  const fromIso = `${filters.from}T00:00:00-03:00`;
  const toIso = `${filters.to}T23:59:59.999-03:00`;

  let metricsQuery = supabase
    .from("meta_metrics")
    .select(
      "ad_account_id,date,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,status,budget,spend,impressions,link_clicks,landing_page_views,created_at",
    )
    .gte("date", filters.from)
    .lte("date", filters.to);

  if (filters.conta !== "all") {
    metricsQuery = metricsQuery.eq("ad_account_id", filters.conta);
  } else if (accounts.length > 0) {
    metricsQuery = metricsQuery.in(
      "ad_account_id",
      accounts.map((a) => a.id),
    );
  }

  let ordersQuery = supabase
    .from("sales_orders")
    .select("product_name,net_amount,utm_campaign,utm_medium,utm_content")
    .eq("status", "approved")
    .gte("created_at", fromIso)
    .lte("created_at", toIso);

  if (filters.produto !== "all") {
    ordersQuery = ordersQuery.eq("product_name", filters.produto);
  }

  const [metricsRes, ordersRes] = await Promise.all([metricsQuery, ordersQuery]);
  const metrics = (metricsRes.data ?? []) as MetricDb[];
  const orders = (ordersRes.data ?? []) as OrderDb[];

  const products = Array.from(
    new Set(orders.map((o) => o.product_name).filter(Boolean)),
  ).sort();

  const accountSyncMap = new Map(
    accounts.map((a) => [a.id, a.last_sync_at]),
  );

  // Build maps for each level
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
      let sales = 0;
      let revenue = 0;
      for (const o of orders) {
        if (utmMatches(o[utmField], item.name, item.externalId)) {
          sales += 1;
          revenue += Number(o.net_amount ?? 0);
        }
      }
      return finalizeRow({ ...item, sales, revenue });
    });

  const accountRows: MetaTableRow[] = Array.from(accMap.values()).map((acc) => {
    let sales = 0;
    let revenue = 0;
    for (const o of orders) {
      const matched = Array.from(acc.entityNames).some((name) =>
        utmMatches(o.utm_campaign, name, null),
      ) || Array.from(acc.entityIds).some((id) =>
        utmMatches(o.utm_campaign, null, id),
      );
      if (matched) {
        sales += 1;
        revenue += Number(o.net_amount ?? 0);
      }
    }
    return finalizeRow({ ...acc, sales, revenue });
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

  const latestSync = accounts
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

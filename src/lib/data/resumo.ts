import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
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

export type ResumoPeriod =
  | "today"
  | "yesterday"
  | "last_7d"
  | "this_month"
  | "custom";

export type ResumoFilters = {
  periodo: ResumoPeriod;
  from: string; // yyyy-mm-dd
  to: string; // yyyy-mm-dd
  bm: string; // "all" | business_id | "personal"
  conta: string; // "all" | ad_accounts.id
  fonte: string; // "all" | utm_source
  plataforma: string; // "all" | checkout platform
  produto: string; // "all" | product_name
};

export type HourlyPoint = {
  hour: string; // "00:00"
  revenue: number;
  spend: number;
  profit: number;
  sales: number;
};

export type WeekdayPoint = {
  day: string;
  sales: number;
  revenue: number;
};

export type ProductSaleItem = {
  name: string;
  count: number;
  revenue: number;
};

export type SourceSaleItem = {
  source: string;
  count: number;
  revenue: number;
};

export type ApprovalItem = {
  method: "Cartão" | "Pix" | "Boleto";
  approved: number;
  total: number;
  rate: number;
};

export type ResumoData = {
  hasAnyData: boolean;
  filterOptions: {
    businesses: MetaBusinessOption[];
    accounts: {
      id: string;
      accountId?: string;
      name: string;
      platform: string;
      businessId?: string;
      businessName?: string;
      selected?: boolean;
    }[];
    selectedAccountId?: string | null;
    selectedBusinessId?: string | null;
    sources: string[];
    platforms: string[];
    products: string[];
  };
  kpis: {
    netRevenue: number;
    grossRevenue: number;
    spend: number;
    roas: number;
    profit: number;
    approvedCount: number;
    salesByProduct: ProductSaleItem[];
    pendingSales: {
      count: number;
      itemsCount: number;
      amount: number;
      grossAmount: number;
    };
    roi: number;
    productCosts: number;
    refundedSales: { count: number; itemsCount: number; amount: number };
    margin: number;
    additionalExpenses: number;
    salesTax: number;
    refundRate: number;
    gatewayFees: number;
    cpa: number;
    totalTax: number;
    chargebackRate: number;
    metaTax: number;
  };
  funnel: {
    clicks: number;
    pageViews: number;
    ics: number;
    initiatedSales: number;
    approvedSales: number;
  };
  hourlyCumulative: HourlyPoint[];
  hourlyBar: HourlyPoint[];
  paymentDonut: { name: string; value: number; amount: number; color: string }[];
  salesBySource: SourceSaleItem[];
  approvalRates: ApprovalItem[];
  salesByWeekday: WeekdayPoint[];
};

const SAO_PAULO_TZ = "America/Sao_Paulo";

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

export function resolveResumoFilters(
  raw: Record<string, string | string[] | undefined>,
): ResumoFilters {
  const str = (k: string, fallback = "all") => {
    const v = raw[k];
    return typeof v === "string" && v.trim() ? v.trim() : fallback;
  };

  const today = formatDateInTZ(new Date());
  const rawPeriod = str("periodo", "today");
  const periodo: ResumoPeriod = (
    ["today", "yesterday", "last_7d", "this_month", "custom"] as const
  ).includes(rawPeriod as ResumoPeriod)
    ? (rawPeriod as ResumoPeriod)
    : "today";

  let from = today;
  let to = today;

  if (periodo === "yesterday") {
    from = addDays(today, -1);
    to = from;
  } else if (periodo === "last_7d") {
    from = addDays(today, -6);
    to = today;
  } else if (periodo === "this_month") {
    from = `${today.slice(0, 8)}01`;
    to = today;
  } else if (periodo === "custom") {
    const f = str("from", today);
    const t = str("to", today);
    from = /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : today;
    to = /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : today;
    if (from > to) [from, to] = [to, from];
  }

  return {
    periodo,
    from,
    to,
    bm: str("bm"),
    conta: str("conta"),
    fonte: str("fonte"),
    plataforma: str("plataforma"),
    produto: str("produto"),
  };
}

const safeDiv = (a: number, b: number) => (b === 0 ? 0 : a / b);

function createEmptyResumo(
  accounts: ResumoData["filterOptions"]["accounts"] = [],
  businesses: MetaBusinessOption[] = [],
  selectedAccountId: string | null = null,
  selectedBusinessId: string | null = null,
): ResumoData {
  const hours = Array.from({ length: 24 }, (_, h) => ({
    hour: `${String(h).padStart(2, "0")}:00`,
    revenue: 0,
    spend: 0,
    profit: 0,
    sales: 0,
  }));
  const days = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((day) => ({
    day,
    sales: 0,
    revenue: 0,
  }));

  return {
    hasAnyData: false,
    filterOptions: {
      businesses,
      accounts,
      selectedAccountId,
      selectedBusinessId,
      sources: [],
      platforms: ["hotmart", "kiwify", "kirvano", "cakto", "mercadopago"],
      products: [],
    },
    kpis: {
      netRevenue: 0,
      grossRevenue: 0,
      spend: 0,
      roas: 0,
      profit: 0,
      approvedCount: 0,
      salesByProduct: [],
      pendingSales: { count: 0, itemsCount: 0, amount: 0, grossAmount: 0 },
      roi: 0,
      productCosts: 0,
      refundedSales: { count: 0, itemsCount: 0, amount: 0 },
      margin: 0,
      additionalExpenses: 0,
      salesTax: 0,
      refundRate: 0,
      gatewayFees: 0,
      cpa: 0,
      totalTax: 0,
      chargebackRate: 0,
      metaTax: 0,
    },
    funnel: {
      clicks: 0,
      pageViews: 0,
      ics: 0,
      initiatedSales: 0,
      approvedSales: 0,
    },
    hourlyCumulative: hours,
    hourlyBar: hours,
    paymentDonut: [
      { name: "Pix", value: 0, amount: 0, color: "#21FFA2" },
      { name: "Cartão", value: 0, amount: 0, color: "#2563EB" },
      { name: "Débito", value: 0, amount: 0, color: "#9896DC" },
      { name: "Boleto", value: 0, amount: 0, color: "#F59E0B" },
    ],
    salesBySource: [],
    approvalRates: [
      { method: "Cartão", approved: 0, total: 0, rate: 0 },
      { method: "Pix", approved: 0, total: 0, rate: 0 },
      { method: "Boleto", approved: 0, total: 0, rate: 0 },
    ],
    salesByWeekday: days,
  };
}

type MetaMetricRow = {
  ad_account_id: string;
  hour: number;
  spend: number;
  link_clicks: number;
  landing_page_views: number;
  initiate_checkout: number;
};

type SalesOrderRow = {
  external_order_id: string;
  platform: string;
  product_name: string;
  status: "approved" | "pending" | "refunded" | "chargeback" | "refused";
  payment_method: "pix" | "credit_card" | "debit_card" | "boleto" | "other";
  gross_amount: number;
  net_amount: number;
  utm_source: string | null;
  utm_campaign: string | null;
  utm_term?: string | null;
  sck?: string | null;
  xcod?: string | null;
  created_at: string;
  dashboard_id?: string | null;
};

type TaxExpenseRow = {
  type:
    | "sales_tax"
    | "meta_tax"
    | "gateway_fee"
    | "product_cost"
    | "additional_expense";
  value_type: "percentage" | "fixed";
  value: number;
  active: boolean;
};

export async function getResumoData(filters: ResumoFilters): Promise<ResumoData> {
  if (!isSupabaseConfigured) return createEmptyResumo();

  const supabase = await createClient();

  const fromIso = `${filters.from}T00:00:00-03:00`;
  const toIso = `${filters.to}T23:59:59.999-03:00`;

  const { activeDashboardId, isDefaultDashboard } = await resolveActiveDashboard(supabase);

  const [{ businesses, accounts: metaAccounts, selectedAccountId, selectedBusinessId, otherPlatformAccounts, notMigrated }, taxesRes] =
    await Promise.all([
      loadDashboardMetaHierarchy(supabase, activeDashboardId, isDefaultDashboard),
      supabase
        .from("taxes_expenses")
        .select("type,value_type,value,active")
        .eq("active", true),
    ]);

  if (notMigrated) {
    return createEmptyResumo();
  }

  const accountOptions: ResumoData["filterOptions"]["accounts"] = [
    ...metaAccounts.map((a) => ({
      id: a.id,
      accountId: a.accountId,
      name: a.name,
      platform: "meta",
      businessId: a.businessId,
      businessName: a.businessName,
      selected: a.selected,
    })),
    ...otherPlatformAccounts.map((a) => ({
      id: a.id,
      accountId: a.account_id,
      name: a.name,
      platform: a.platform,
    })),
  ];

  // Respect both the active dashboard's BM/account scope AND the traffic source filter
  const isMetaSource =
    filters.fonte === "all" || /^(fb|meta|facebook|ig|instagram)$/i.test(filters.fonte);
  const scopedMetaAccounts = resolveScopedMetaAccounts(
    metaAccounts,
    filters.bm,
    filters.conta,
  );
  const validAccountIds = isMetaSource
    ? [
        ...scopedMetaAccounts.map((a) => a.id),
        ...otherPlatformAccounts
          .filter((a) => filters.conta === "all" || a.id === filters.conta)
          .map((a) => a.id),
      ]
    : [];

  const metaPromise =
    validAccountIds.length === 0
      ? Promise.resolve({ data: [] as MetaMetricRow[], error: null })
      : supabase
          .from("meta_metrics")
          .select(
            "ad_account_id,hour,spend,link_clicks,landing_page_views,initiate_checkout",
          )
          .gte("date", filters.from)
          .lte("date", filters.to)
          .in("ad_account_id", validAccountIds);

  const buildOrdersQuery = (withDashboardCol: boolean) => {
    const cols = withDashboardCol
      ? "external_order_id,platform,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_term,sck,xcod,created_at,dashboard_id"
      : "external_order_id,platform,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_term,sck,xcod,created_at";

    let q = supabase
      .from("sales_orders")
      .select(cols)
      .gte("created_at", fromIso)
      .lte("created_at", toIso);

    if (filters.fonte !== "all") {
      q = q.eq("utm_source", filters.fonte);
    }
    if (filters.plataforma !== "all") {
      q = q.eq("platform", filters.plataforma);
    }
    if (filters.produto !== "all") {
      q = q.eq("product_name", filters.produto);
    }
    return q;
  };

  const [metaRes, initialOrdersRes] = await Promise.all([
    metaPromise,
    buildOrdersQuery(true),
  ]);

  let ordersRes = initialOrdersRes;
  let hasOrdersDashboardCol = true;
  if (ordersRes.error && ordersRes.error.message.includes("dashboard_id")) {
    hasOrdersDashboardCol = false;
    ordersRes = await buildOrdersQuery(false);
  }

  if (metaRes.error?.code === "42P01" || ordersRes.error?.code === "42P01") {
    return createEmptyResumo(accountOptions, businesses, selectedAccountId, selectedBusinessId);
  }

  const metaRows = (metaRes.data ?? []) as MetaMetricRow[];
  let rawOrders = (ordersRes.data ?? []) as unknown as SalesOrderRow[];

  if (rawOrders.some((o) => isSyntheticWebhookSmokeTestOrder(o))) {
    await purgeSyntheticSmokeTestOrders(supabase).catch(() => 0);
    rawOrders = rawOrders.filter((o) => !isSyntheticWebhookSmokeTestOrder(o));
  }

  // Auto-repair any historical Hotmart order whose net_amount accidentally stored the MARKETPLACE fee
  const hasSuspectHotmartOrder = rawOrders.some(
    (o) =>
      o.platform === "hotmart" &&
      Number(o.gross_amount ?? 0) > 0 &&
      Number(o.net_amount ?? 0) > 0 &&
      Number(o.net_amount ?? 0) <= Number(o.gross_amount ?? 0) * 0.45,
  );
  if (hasSuspectHotmartOrder) {
    const repairedCount = await repairHotmartOrdersForUser(supabase);
    if (repairedCount > 0) {
      const refreshed = await buildOrdersQuery(hasOrdersDashboardCol);
      if (refreshed.data) {
        rawOrders = refreshed.data as unknown as SalesOrderRow[];
      }
    }
  }

  // Scope orders to the active dashboard cleanly (test ID -> Meta campaign -> pixel/learned product -> stored dashboard_id)
  const routingCtx = await loadOrderRoutingContext(supabase, undefined, rawOrders);
  const orders = rawOrders.filter((o) =>
    orderBelongsToDashboard(o, activeDashboardId, isDefaultDashboard, routingCtx),
  );

  const taxes = (taxesRes.data ?? []) as TaxExpenseRow[];
  const empty = createEmptyResumo(accountOptions, businesses, selectedAccountId, selectedBusinessId);

  const sourcesSet = new Set<string>();
  const productsSet = new Set<string>();
  orders.forEach((o) => {
    if (o.utm_source) sourcesSet.add(o.utm_source);
    if (o.product_name) productsSet.add(o.product_name);
  });

  if (metaRows.length === 0 && orders.length === 0) {
    return {
      ...empty,
      filterOptions: {
        ...empty.filterOptions,
        sources: Array.from(sourcesSet).sort(),
        products: Array.from(productsSet).sort(),
      },
    };
  }

  // Aggregate Meta metrics
  let spend = 0;
  let clicks = 0;
  let pageViews = 0;
  let ics = 0;
  const hourlySpend = Array.from({ length: 24 }, () => 0);

  for (const m of metaRows) {
    const s = Number(m.spend ?? 0);
    spend += s;
    clicks += Number(m.link_clicks ?? 0);
    pageViews += Number(m.landing_page_views ?? 0);
    ics += Number(m.initiate_checkout ?? 0);
    const h = Math.min(23, Math.max(0, Number(m.hour ?? 0)));
    hourlySpend[h] += s;
  }

  // Aggregate Sales Orders (with Hotmart Order Bumps grouped to rootCheckoutKey for counts)
  let netRevenue = 0;
  let grossRevenue = 0;
  let pendingAmount = 0;
  let pendingGrossAmount = 0;
  let pendingItemsCount = 0;
  let refundedAmount = 0;
  let refundedItemsCount = 0;

  const approvedCheckouts = new Set<string>();
  const pendingCheckouts = new Set<string>();
  const refundedCheckouts = new Set<string>();
  const chargebackCheckouts = new Set<string>();
  const allCheckouts = new Set<string>();

  const hourlyRev = Array.from({ length: 24 }, () => 0);
  const hourlySales = Array.from({ length: 24 }, () => 0);
  const weekdayMap = Array.from({ length: 7 }, () => ({ sales: 0, revenue: 0 }));

  const productMap = new Map<string, { count: number; revenue: number }>();
  const sourceMap = new Map<string, { count: number; revenue: number }>();

  const paymentCounts: Record<
    "pix" | "credit_card" | "debit_card" | "boleto",
    { count: number; amount: number }
  > = {
    pix: { count: 0, amount: 0 },
    credit_card: { count: 0, amount: 0 },
    debit_card: { count: 0, amount: 0 },
    boleto: { count: 0, amount: 0 },
  };

  const approvalBuckets: Record<
    "Cartão" | "Pix" | "Boleto",
    { approved: number; total: number }
  > = {
    Cartão: { approved: 0, total: 0 },
    Pix: { approved: 0, total: 0 },
    Boleto: { approved: 0, total: 0 },
  };

  const seenApprovalCheckouts = new Set<string>();
  const seenApprovedHourlyCheckouts = new Set<string>();

  const hourFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: SAO_PAULO_TZ,
    hour: "numeric",
    hour12: false,
  });
  const weekdayFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: SAO_PAULO_TZ,
    weekday: "short",
  });
  const WEEKDAY_IDX: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  for (const o of orders) {
    const net = Number(o.net_amount ?? 0);
    const gross = Number(o.gross_amount ?? 0);
    const checkoutKey = rootCheckoutKey(o.platform, o.external_order_id);
    allCheckouts.add(checkoutKey);

    const methodBucket =
      o.payment_method === "pix"
        ? "Pix"
        : o.payment_method === "boleto"
          ? "Boleto"
          : o.payment_method === "credit_card" || o.payment_method === "debit_card"
            ? "Cartão"
            : null;
    if (methodBucket && !seenApprovalCheckouts.has(`${methodBucket}:${checkoutKey}:${o.status}`)) {
      seenApprovalCheckouts.add(`${methodBucket}:${checkoutKey}:${o.status}`);
      approvalBuckets[methodBucket].total += 1;
      if (o.status === "approved") approvalBuckets[methodBucket].approved += 1;
    }

    if (o.status === "approved") {
      const isFirstCheckoutRow = !approvedCheckouts.has(checkoutKey);
      approvedCheckouts.add(checkoutKey);
      netRevenue += net;
      grossRevenue += gross;

      const dt = new Date(o.created_at);
      const hRaw = Number(hourFmt.format(dt));
      const h = Number.isFinite(hRaw) ? hRaw % 24 : 0;
      hourlyRev[h] += net;

      const wd = WEEKDAY_IDX[weekdayFmt.format(dt)] ?? 0;
      weekdayMap[wd].revenue += net;

      if (isFirstCheckoutRow && !seenApprovedHourlyCheckouts.has(checkoutKey)) {
        seenApprovedHourlyCheckouts.add(checkoutKey);
        hourlySales[h] += 1;
        weekdayMap[wd].sales += 1;

        const src = o.utm_source || "Direto / Sem UTM";
        const prevSrc = sourceMap.get(src) ?? { count: 0, revenue: 0 };
        sourceMap.set(src, {
          count: prevSrc.count + 1,
          revenue: prevSrc.revenue + net,
        });

        if (o.payment_method in paymentCounts) {
          const pm = o.payment_method as keyof typeof paymentCounts;
          paymentCounts[pm].count += 1;
          paymentCounts[pm].amount += net;
        }
      } else {
        // Still attribute Order Bump revenue to source & payment method
        const src = o.utm_source || "Direto / Sem UTM";
        const prevSrc = sourceMap.get(src) ?? { count: 0, revenue: 0 };
        sourceMap.set(src, {
          count: prevSrc.count,
          revenue: prevSrc.revenue + net,
        });
        if (o.payment_method in paymentCounts) {
          const pm = o.payment_method as keyof typeof paymentCounts;
          paymentCounts[pm].amount += net;
        }
      }

      const pName = o.product_name || "Produto sem nome";
      const prevProd = productMap.get(pName) ?? { count: 0, revenue: 0 };
      productMap.set(pName, {
        count: prevProd.count + 1,
        revenue: prevProd.revenue + net,
      });
    } else if (o.status === "pending") {
      pendingCheckouts.add(checkoutKey);
      pendingItemsCount += 1;
      pendingAmount += net;
      pendingGrossAmount += gross;
    } else if (o.status === "refunded") {
      refundedCheckouts.add(checkoutKey);
      refundedItemsCount += 1;
      refundedAmount += net;
    } else if (o.status === "chargeback") {
      chargebackCheckouts.add(checkoutKey);
    }
  }

  const approvedCount = approvedCheckouts.size;
  const pendingCount = pendingCheckouts.size;
  const refundedCount = refundedCheckouts.size;
  const chargebackCount = chargebackCheckouts.size;
  const totalCheckouts = allCheckouts.size;

  // Taxes & expenses calculation
  let salesTax = 0;
  let metaTax = 0;
  let gatewayFees = 0;
  let productCosts = 0;
  let additionalExpenses = 0;

  for (const t of taxes) {
    const val = Number(t.value ?? 0);
    if (t.type === "sales_tax") {
      salesTax += t.value_type === "percentage" ? netRevenue * (val / 100) : val;
    } else if (t.type === "meta_tax") {
      metaTax += t.value_type === "percentage" ? spend * (val / 100) : val;
    } else if (t.type === "gateway_fee") {
      gatewayFees +=
        t.value_type === "percentage"
          ? netRevenue * (val / 100)
          : val * approvedCount;
    } else if (t.type === "product_cost") {
      productCosts +=
        t.value_type === "percentage"
          ? netRevenue * (val / 100)
          : val * approvedCount;
    } else if (t.type === "additional_expense") {
      additionalExpenses +=
        t.value_type === "percentage" ? netRevenue * (val / 100) : val;
    }
  }

  const totalTax = salesTax + metaTax;
  const totalDeductions =
    salesTax + metaTax + gatewayFees + productCosts + additionalExpenses;

  const profit = netRevenue - spend - totalDeductions;
  const roas = safeDiv(netRevenue, spend);
  const roi = safeDiv(profit, spend) * 100;
  const margin = safeDiv(profit, netRevenue) * 100;
  const cpa = safeDiv(spend, approvedCount);
  const refundRate = safeDiv(refundedCount, totalCheckouts) * 100;
  const chargebackRate = safeDiv(chargebackCount, totalCheckouts) * 100;

  const hourlyBar: HourlyPoint[] = [];
  const hourlyCumulative: HourlyPoint[] = [];
  let cumRev = 0;
  let cumSpend = 0;

  for (let h = 0; h < 24; h++) {
    const rev = hourlyRev[h];
    const spd = hourlySpend[h];
    cumRev += rev;
    cumSpend += spd;
    const label = `${String(h).padStart(2, "0")}:00`;
    hourlyBar.push({
      hour: label,
      revenue: rev,
      spend: spd,
      profit: rev - spd,
      sales: hourlySales[h],
    });
    hourlyCumulative.push({
      hour: label,
      revenue: cumRev,
      spend: cumSpend,
      profit: cumRev - cumSpend,
      sales: hourlySales[h],
    });
  }

  const dayNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const salesByWeekday: WeekdayPoint[] = dayNames.map((day, idx) => ({
    day,
    sales: weekdayMap[idx].sales,
    revenue: weekdayMap[idx].revenue,
  }));

  const initiatedCheckouts = new Set<string>([
    ...approvedCheckouts,
    ...pendingCheckouts,
  ]);

  return {
    hasAnyData: true,
    filterOptions: {
      businesses,
      accounts: accountOptions,
      selectedAccountId,
      selectedBusinessId,
      sources: Array.from(sourcesSet).sort(),
      platforms: ["hotmart", "kiwify", "kirvano", "cakto", "mercadopago"],
      products: Array.from(productsSet).sort(),
    },
    kpis: {
      netRevenue,
      grossRevenue,
      spend,
      roas,
      profit,
      approvedCount,
      salesByProduct: Array.from(productMap.entries())
        .map(([name, v]) => ({ name, ...v }))
        .sort((a, b) => b.revenue - a.revenue),
      pendingSales: {
        count: pendingCount,
        itemsCount: pendingItemsCount,
        amount: pendingAmount,
        grossAmount: pendingGrossAmount,
      },
      roi,
      productCosts,
      refundedSales: {
        count: refundedCount,
        itemsCount: refundedItemsCount,
        amount: refundedAmount,
      },
      margin,
      additionalExpenses,
      salesTax,
      refundRate,
      gatewayFees,
      cpa,
      totalTax,
      chargebackRate,
      metaTax,
    },
    funnel: {
      clicks,
      pageViews,
      ics,
      initiatedSales: initiatedCheckouts.size,
      approvedSales: approvedCount,
    },
    hourlyCumulative,
    hourlyBar,
    paymentDonut: [
      { name: "Pix", value: paymentCounts.pix.count, amount: paymentCounts.pix.amount, color: "#21FFA2" },
      { name: "Cartão", value: paymentCounts.credit_card.count, amount: paymentCounts.credit_card.amount, color: "#2563EB" },
      { name: "Débito", value: paymentCounts.debit_card.count, amount: paymentCounts.debit_card.amount, color: "#9896DC" },
      { name: "Boleto", value: paymentCounts.boleto.count, amount: paymentCounts.boleto.amount, color: "#F59E0B" },
    ],
    salesBySource: Array.from(sourceMap.entries())
      .map(([source, v]) => ({ source, ...v }))
      .sort((a, b) => b.count - a.count),
    approvalRates: (["Cartão", "Pix", "Boleto"] as const).map((method) => {
      const b = approvalBuckets[method];
      return {
        method,
        approved: b.approved,
        total: b.total,
        rate: safeDiv(b.approved, b.total) * 100,
      };
    }),
    salesByWeekday,
  };
}

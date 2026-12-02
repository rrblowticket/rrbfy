import type {
  MetricRow,
  PerformanceMetrics,
  PlatformId,
  SummaryMetrics,
} from "@/lib/types/analytics";

export const EMPTY_METRICS: PerformanceMetrics = {
  spend: 0,
  impressions: 0,
  clicks: 0,
  pageViews: 0,
  initiatedCheckouts: 0,
  approvedSales: 0,
  pendingSales: 0,
  refundedSales: 0,
  revenue: 0,
  netRevenue: 0,
  profit: 0,
};

const safeDiv = (a: number, b: number) => (b === 0 ? 0 : a / b);

/** Derived KPIs — the single place where ROAS/ROI/CPA/margin are defined. */
export function deriveKpis(m: PerformanceMetrics) {
  return {
    roas: safeDiv(m.revenue, m.spend),
    roi: safeDiv(m.profit, m.spend) * 100,
    cpa: safeDiv(m.spend, m.approvedSales),
    margin: safeDiv(m.profit, m.netRevenue) * 100,
    ctr: safeDiv(m.clicks, m.impressions) * 100,
    cpc: safeDiv(m.spend, m.clicks),
    approvalRate: safeDiv(m.approvedSales, m.approvedSales + m.pendingSales) * 100,
  };
}

export function aggregate(rows: MetricRow[]): PerformanceMetrics {
  return rows.reduce<PerformanceMetrics>((acc, r) => {
    (Object.keys(acc) as (keyof PerformanceMetrics)[]).forEach((k) => {
      acc[k] += r.metrics[k];
    });
    return acc;
  }, { ...EMPTY_METRICS });
}

export function emptySummary(): SummaryMetrics {
  const k = deriveKpis(EMPTY_METRICS);
  return {
    ...EMPTY_METRICS,
    roas: k.roas,
    roi: k.roi,
    cpa: k.cpa,
    margin: k.margin,
    approvalRate: k.approvalRate,
    salesByPayment: { pix: 0, card: 0, boleto: 0, other: 0 },
    spendByPlatform: {
      meta: 0,
      google: 0,
      kwai: 0,
      tiktok: 0,
      taboola: 0,
    } satisfies Record<PlatformId, number>,
  };
}

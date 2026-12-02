/**
 * Domain types for rrbfy. These mirror the Supabase schema in
 * supabase/migrations and are the contract platform connectors (Etapa 2)
 * must fulfil.
 */

export type PlatformId = "meta" | "google" | "kwai" | "tiktok" | "taboola";

export type EntityStatus = "active" | "paused" | "archived" | "deleted";

export type DateRangePreset =
  | "today"
  | "yesterday"
  | "last_7d"
  | "last_30d"
  | "this_month"
  | "last_month"
  | "custom";

export type DateRange = {
  preset: DateRangePreset;
  /** ISO date (yyyy-mm-dd), inclusive */
  from: string;
  /** ISO date (yyyy-mm-dd), inclusive */
  to: string;
};

export type Dashboard = {
  id: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
};

export type AdAccount = {
  id: string;
  platform: PlatformId;
  externalId: string;
  name: string;
  currency: string;
  timezone: string;
  status: EntityStatus;
  dashboardId: string;
};

/** Core performance metrics shared by every level (account → ad). */
export type PerformanceMetrics = {
  spend: number;
  impressions: number;
  clicks: number;
  /** Landing page views / page views */
  pageViews: number;
  initiatedCheckouts: number;
  approvedSales: number;
  pendingSales: number;
  refundedSales: number;
  /** Gross revenue from approved sales */
  revenue: number;
  /** Revenue after fees, taxes and expenses allocation */
  netRevenue: number;
  profit: number;
};

export type MetricRow = {
  id: string;
  externalId: string;
  name: string;
  status: EntityStatus;
  dailyBudget: number | null;
  parentId: string | null;
  metrics: PerformanceMetrics;
};

export type PlatformLevel = "accounts" | "campaigns" | "adsets" | "ads";

export type SummaryMetrics = PerformanceMetrics & {
  roas: number;
  roi: number;
  cpa: number;
  margin: number;
  approvalRate: number;
  salesByPayment: { pix: number; card: number; boleto: number; other: number };
  spendByPlatform: Record<PlatformId, number>;
};

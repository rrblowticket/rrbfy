import "server-only";
import type { DateRange, MetricRow, PlatformId, PlatformLevel, SummaryMetrics } from "@/lib/types/analytics";
import { emptySummary } from "@/lib/metrics";
import { CONNECTORS } from "@/lib/platforms";

/**
 * Data access for dashboard pages. Today everything returns empty data;
 * Etapa 2 swaps the bodies for Supabase queries (insights_daily) and/or
 * live connector calls — the page components don't need to change.
 */
export async function getSummary(_dashboardId: string | null, _range?: DateRange): Promise<SummaryMetrics> {
  return emptySummary();
}

export async function getPlatformRows(
  platform: PlatformId,
  _level: PlatformLevel,
  _dashboardId: string | null,
  _range?: DateRange,
): Promise<MetricRow[]> {
  if (!CONNECTORS[platform]) return [];
  return [];
}

/** Hourly series for the Resumo chart (24 points). */
export async function getHourlySeries(_dashboardId: string | null) {
  const zeros = () => Array.from({ length: 24 }, () => 0);
  return {
    labels: Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}h`),
    revenue: zeros(),
    spend: zeros(),
    profit: zeros(),
  };
}

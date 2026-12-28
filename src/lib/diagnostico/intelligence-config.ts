/** Editable low-ticket reference bands. Values are hypotheses, not Meta requirements. */
export type Band = { healthy: number; critical: number | null };
export const BAND_SPECS = {
  cpm: { label: "CPM (R$)", direction: "lower", max: 1000000, healthy: 25, critical: 50 },
  ctr: { label: "CTR de link (%)", direction: "higher", max: 100, healthy: 1.2, critical: 0.7 },
  cpc: { label: "CPC de link (R$)", direction: "lower", max: 1000000, healthy: 1.2, critical: null },
  connect: { label: "Connect Rate (%)", direction: "higher", max: 100, healthy: 90, critical: 80 },
  pageCheckout: { label: "Página → checkout (%)", direction: "higher", max: 100, healthy: 20, critical: 8 },
  pagePurchase: { label: "Página → compra (%)", direction: "higher", max: 100, healthy: 10, critical: 3 },
  checkoutPurchase: { label: "Checkout → compra (%)", direction: "higher", max: 100, healthy: 35, critical: 10 },
  bump: { label: "Order bump / upsell (%)", direction: "higher", max: 100, healthy: 20, critical: 10 },
  hook: { label: "Hook Rate (%)", direction: "higher", max: 100, healthy: 25, critical: 20 },
  hold: { label: "Hold Rate (%)", direction: "higher", max: 100, healthy: 15, critical: null },
  frequency: { label: "Frequência (x)", direction: "lower", max: 1000000, healthy: 2.5, critical: null },
} as const;
export type BandKey = keyof typeof BAND_SPECS;
export const BAND_KEYS = Object.keys(BAND_SPECS) as BandKey[];
export const SAMPLE_LABELS = {
  impressions: "Impressões", clicks: "Cliques de saída / link", visits: "Visitas", checkouts: "Checkouts iniciados",
  purchases: "Compras aprovadas", videoViews: "Visualizações de 3s", days: "Dias com entrega",
} as const;
export type SampleKey = keyof typeof SAMPLE_LABELS;
export const SAMPLE_KEYS = Object.keys(SAMPLE_LABELS) as SampleKey[];
export type IntelligenceSettings = {
  bands: Record<BandKey, Band>;
  cpvCriticalPct: number;
  cpiCriticalPct: number | null;
  roas: { healthy: number; attentionMin: number; criticalBelow: number };
  minimums: Record<SampleKey, number>;
};
export function defaultIntelligenceSettings(cpvHealthy = 5): IntelligenceSettings {
  return {
    bands: Object.fromEntries(BAND_KEYS.map(k => [k, { healthy: BAND_SPECS[k].healthy, critical: BAND_SPECS[k].critical }])) as IntelligenceSettings["bands"],
    cpvCriticalPct: Math.max(8, cpvHealthy),
    cpiCriticalPct: null,
    roas: { healthy: 1.8, attentionMin: 1.4, criticalBelow: 1.2 },
    minimums: { impressions: 1000, clicks: 100, visits: 100, checkouts: 20, purchases: 10, videoViews: 100, days: 3 },
  };
}
const finite = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
export function validIntelligenceSettings(raw: unknown, cpv: number, cpi: number): raw is IntelligenceSettings {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as IntelligenceSettings;
  return !!s.bands && BAND_KEYS.every(k => {
    const b = s.bands[k], spec = BAND_SPECS[k];
    if (!b || !finite(b.healthy, 0.01, spec.max)) return false;
    if (b.critical === null) return spec.critical === null;
    return finite(b.critical, 0, spec.max) && (spec.direction === "lower" ? b.critical >= b.healthy : b.critical <= b.healthy);
  }) && finite(s.cpvCriticalPct, cpv, 100) &&
    (s.cpiCriticalPct === null || finite(s.cpiCriticalPct, cpi, 100)) &&
    !!s.roas && finite(s.roas.healthy, 0.01, 1000000) &&
    finite(s.roas.attentionMin, 0, s.roas.healthy) && finite(s.roas.criticalBelow, 0, s.roas.attentionMin) &&
    !!s.minimums && SAMPLE_KEYS.every(k => Number.isInteger(s.minimums[k]) && finite(s.minimums[k], 1, k === "days" ? 366 : 10000000));
}
export type MetricStatus = "healthy" | "attention" | "critical" | "undefined" | "insufficient" | "missing" | "informational";
export function classifyBand(value: number, band: Band, direction: "lower" | "higher", inclusiveHealthy = false): MetricStatus {
  if (direction === "lower") {
    if (inclusiveHealthy ? value <= band.healthy : value < band.healthy) return "healthy";
    return band.critical !== null && value > band.critical ? "critical" : "attention";
  }
  if (inclusiveHealthy ? value >= band.healthy : value > band.healthy) return "healthy";
  return band.critical !== null && value < band.critical ? "critical" : "attention";
}
export function classifyRoas(value: number, band: IntelligenceSettings["roas"]): MetricStatus {
  return value > band.healthy ? "healthy" : value >= band.attentionMin ? "attention" : value < band.criticalBelow ? "critical" : "undefined";
}

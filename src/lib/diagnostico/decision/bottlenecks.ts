import { METRIC_CATALOG, STAGE_NAMES, type MetricId, type MetricStage } from "../metric-catalog";
import type { IntelligenceMetric } from "../intelligence";

export type BottleneckDimension = "criativo_trafego" | "pagina" | "checkout" | "financeiro";

export type BottleneckFinding = {
  dimension: BottleneckDimension;
  stageLabel: string;
  severity: "critical" | "attention";
  metricId: MetricId;
  metricLabel: string;
  observedReason: string;
  hypothesis: string;
  howToInvestigate: string;
};

const DIMENSION_BY_STAGE: Record<MetricStage, BottleneckDimension> = {
  criativo: "criativo_trafego",
  trafego: "criativo_trafego",
  pagina: "pagina",
  checkout: "checkout",
  financeiro: "financeiro",
};

const PRIORITY_ORDER: MetricId[] = [
  // 1. Criativo e tráfego
  "hook",
  "ctr",
  "cpm",
  "cpc",
  "frequency",
  "hold",
  // 2. Página de vendas
  "connect",
  "cpv",
  "pageCheckout",
  "pagePurchase",
  // 3. Checkout
  "cpi",
  "checkoutPurchase",
  "bump",
  // 4. Viabilidade financeira
  "cpa",
  "roas",
  "margin",
];

/**
 * Crosses Stage 02 classified metrics to rank primary and secondary
 * bottlenecks as testable hypotheses (never claiming correlation = causation).
 */
export function identifyBottlenecks(metrics: IntelligenceMetric[]): {
  primary: BottleneckFinding | null;
  secondary: BottleneckFinding[];
} {
  const findings: BottleneckFinding[] = [];
  const seenDimensions = new Set<BottleneckDimension>();

  for (const severity of ["critical", "attention"] as const) {
    for (const id of PRIORITY_ORDER) {
      const m = metrics.find((item) => item.id === id && item.status === severity);
      if (!m) continue;
      const def = METRIC_CATALOG[id];
      const dimension = DIMENSION_BY_STAGE[def.stage];
      if (seenDimensions.has(dimension)) continue;
      seenDimensions.add(dimension);

      findings.push({
        dimension,
        stageLabel: STAGE_NAMES[def.stage],
        severity,
        metricId: id,
        metricLabel: def.shortName,
        observedReason: m.reason,
        hypothesis: `Hipótese na etapa "${STAGE_NAMES[def.stage]}": ${def.shortName} está em nível ${
          severity === "critical" ? "crítico" : "de atenção"
        } e pode estar limitando o desempenho do funil.`,
        howToInvestigate: def.action,
      });
    }
  }

  return {
    primary: findings[0] ?? null,
    secondary: findings.slice(1),
  };
}

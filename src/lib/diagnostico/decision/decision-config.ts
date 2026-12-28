import type { ProductFinancialProfileInput } from "../types";

export type DecisionComparisonWindow = 1 | 3 | 7 | 14;

/**
 * Editable decision-engine parameters stored per offer inside
 * `benchmarks.lowTicket.decision` (additive, no DB migration required).
 */
export type DecisionSettings = {
  /** Percentual sugerido de aumento de orçamento ao ESCALAR (padrão: 20%) */
  scaleIncreasePct: number;
  /** Percentual sugerido de redução de orçamento ao OTIMIZAR/reduzir (padrão: 25%) */
  reduceDecreasePct: number;
  /** Limite de gasto sem nenhuma compra aprovada antes de considerar pausa (R$) */
  noSaleSpendLimit: number;
  /** Quantidade mínima de vendas aprovadas para considerar escala */
  minSalesToScale: number;
  /** Mínimo de impressões */
  minImpressions: number;
  /** Mínimo de cliques */
  minClicks: number;
  /** Mínimo de visualizações de página (LPV) */
  minVisits: number;
  /** Mínimo de checkouts iniciados (IC) */
  minCheckouts: number;
  /** CPA máximo tolerável opcional (quando null, prioriza CPA alvo financeiro) */
  maxTolerableCpa: number | null;
  /** ROAS líquido mínimo para considerar escala */
  minRoas: number;
  /** Margem de lucro líquida mínima (%) para considerar escala */
  minProfitMarginPct: number;
  /** Período mínimo de dias com entrega antes de decisões de escala/pausa */
  minAnalysisDays: number;
  /** Intervalo recomendado entre alterações de orçamento (horas) */
  budgetChangeCooldownHours: number;
  /** Janela padrão de comparação temporal (dias) */
  comparisonWindowDays: DecisionComparisonWindow;
};

export function defaultDecisionSettings(
  overrides?: Partial<DecisionSettings>,
): DecisionSettings {
  return {
    scaleIncreasePct: 20,
    reduceDecreasePct: 25,
    noSaleSpendLimit: 100,
    minSalesToScale: 10,
    minImpressions: 1000,
    minClicks: 100,
    minVisits: 100,
    minCheckouts: 20,
    maxTolerableCpa: null,
    minRoas: 1.4,
    minProfitMarginPct: 15,
    minAnalysisDays: 3,
    budgetChangeCooldownHours: 48,
    comparisonWindowDays: 7,
    ...overrides,
  };
}

const finite = (n: unknown, min: number, max: number): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;

export function validDecisionSettings(raw: unknown): raw is DecisionSettings {
  if (!raw || typeof raw !== "object") return false;
  const s = raw as DecisionSettings;
  return (
    finite(s.scaleIncreasePct, 1, 100) &&
    finite(s.reduceDecreasePct, 1, 90) &&
    finite(s.noSaleSpendLimit, 1, 1_000_000) &&
    Number.isInteger(s.minSalesToScale) &&
    finite(s.minSalesToScale, 1, 100_000) &&
    Number.isInteger(s.minImpressions) &&
    finite(s.minImpressions, 1, 10_000_000) &&
    Number.isInteger(s.minClicks) &&
    finite(s.minClicks, 1, 10_000_000) &&
    Number.isInteger(s.minVisits) &&
    finite(s.minVisits, 1, 10_000_000) &&
    Number.isInteger(s.minCheckouts) &&
    finite(s.minCheckouts, 1, 10_000_000) &&
    (s.maxTolerableCpa === null || finite(s.maxTolerableCpa, 0.01, 1_000_000)) &&
    finite(s.minRoas, 0.01, 1000) &&
    finite(s.minProfitMarginPct, 0, 99) &&
    Number.isInteger(s.minAnalysisDays) &&
    finite(s.minAnalysisDays, 1, 365) &&
    Number.isInteger(s.budgetChangeCooldownHours) &&
    finite(s.budgetChangeCooldownHours, 1, 720) &&
    [1, 3, 7, 14].includes(s.comparisonWindowDays)
  );
}

/**
 * Resolves decision settings from a profile, falling back to safe defaults
 * for profiles saved prior to Etapa 03.
 */
export function resolveDecisionSettings(
  profile: ProductFinancialProfileInput,
): DecisionSettings {
  const lt = profile.benchmarks.lowTicket as
    | ({ decision?: unknown } & Record<string, unknown>)
    | undefined;
  if (lt?.decision && validDecisionSettings(lt.decision)) {
    return lt.decision;
  }
  const defaults = defaultDecisionSettings();
  return {
    ...defaults,
    minProfitMarginPct:
      Number.isFinite(profile.targetMarginPct) && profile.targetMarginPct >= 0
        ? Math.min(99, profile.targetMarginPct)
        : defaults.minProfitMarginPct,
  };
}

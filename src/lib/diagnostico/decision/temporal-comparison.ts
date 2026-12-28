export type TemporalPeriodKey =
  | "today"
  | "yesterday"
  | "last_3d"
  | "last_7d"
  | "last_14d"
  | "custom";

export type PeriodMetricsSnapshot = {
  label: string;
  days: number;
  isComplete: boolean;
  timezone: string;
  objectId?: string | null;
  currency?: string | null;
  updatedAt?: string | null;
  spend: number;
  purchases: number;
  cpa: number | null;
  roas: number | null;
  profit: number | null;
};

export type TemporalDelta = {
  metric: string;
  current: number | null;
  previous: number | null;
  absDiff: number | null;
  pctDiff: number | null;
};

export type TemporalComparisonResult = {
  comparable: boolean;
  periodLabel: string;
  previousPeriodLabel: string | null;
  timezone: string;
  comparisonWindowDays: number | null;
  isPartialPeriod: boolean;
  attributionLagWarning: string | null;
  budgetChangeNote: string | null;
  reasonIfUnavailable: string | null;
  deltas: TemporalDelta[];
};

const PERIOD_LABELS: Record<TemporalPeriodKey, string> = {
  today: "Hoje",
  yesterday: "Ontem",
  last_3d: "Últimos 3 dias",
  last_7d: "Últimos 7 dias",
  last_14d: "Últimos 14 dias",
  custom: "Período personalizado",
};

function computeDelta(
  metric: string,
  current: number | null,
  previous: number | null,
): TemporalDelta {
  if (
    current === null ||
    previous === null ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous)
  ) {
    return { metric, current, previous, absDiff: null, pctDiff: null };
  }
  const absDiff = Math.round((current - previous) * 100) / 100;
  const pctDiff =
    previous !== 0 ? Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10 : null;
  return { metric, current, previous, absDiff, pctDiff };
}

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/**
 * Computes the historical comparison window strictly driven by `comparisonWindowDays`
 * (falling back to the selected period's calendar duration only if invalid).
 */
export function computeComparisonRange(
  since: string,
  until: string,
  comparisonWindowDays: number | null | undefined,
): { prevSince: string; prevUntil: string; windowDays: number; durationDays: number } {
  const startMs = new Date(`${since}T00:00:00Z`).getTime();
  const endMs = new Date(`${until}T00:00:00Z`).getTime();
  const durationDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);
  const windowDays =
    typeof comparisonWindowDays === "number" && Number.isFinite(comparisonWindowDays) && comparisonWindowDays >= 1
      ? Math.max(1, Math.floor(comparisonWindowDays))
      : durationDays;
  const prevUntil = shiftIsoDate(since, -1);
  const prevSince = shiftIsoDate(prevUntil, -(windowDays - 1));
  return { prevSince, prevUntil, windowDays, durationDays };
}

/**
 * Compares the current analysis window against an equivalent previous window.
 * Strictly blocks incompatible durations, timezones, currencies, objects, or
 * incomplete windows — never fabricates missing history.
 */
export function buildTemporalComparison(input: {
  periodKey?: TemporalPeriodKey;
  comparisonWindowDays?: number | null;
  current: PeriodMetricsSnapshot;
  previous?: PeriodMetricsSnapshot | null;
  lastBudgetChangeAt?: string | null;
}): TemporalComparisonResult {
  const timezone = input.current.timezone || "America/Sao_Paulo";
  const periodLabel =
    input.current.label || (input.periodKey ? PERIOD_LABELS[input.periodKey] : "Período atual");
  const isPartial = !input.current.isComplete || input.periodKey === "today";
  const comparisonWindowDays = input.comparisonWindowDays ?? null;

  const attributionLagWarning = isPartial
    ? "Período em andamento ou incompleto: atrasos de atribuição e pagamentos pendentes (ex.: Pix) podem alterar os resultados após o fechamento."
    : input.current.days <= 1
      ? "Janela curta (1 dia): resultados isolados oscilam bastante e podem sofrer atraso de atribuição."
      : null;

  const budgetChangeNote = input.lastBudgetChangeAt
    ? `Última alteração registrada de orçamento em ${input.lastBudgetChangeAt}. Avalie a estabilização antes de comparar diretamente.`
    : null;

  const block = (reason: string): TemporalComparisonResult => ({
    comparable: false,
    periodLabel,
    previousPeriodLabel: input.previous?.label ?? null,
    timezone,
    comparisonWindowDays,
    isPartialPeriod: isPartial,
    attributionLagWarning,
    budgetChangeNote,
    reasonIfUnavailable: reason,
    deltas: [],
  });

  if (!input.previous) {
    return block(
      "Sem histórico do período anterior equivalente para comparação (não inventamos dados).",
    );
  }

  if (input.current.days !== input.previous.days) {
    return block(
      `Períodos incompatíveis para comparação direta (${input.current.days} dias vs. ${input.previous.days} dias).`,
    );
  }

  if (input.current.timezone !== input.previous.timezone) {
    return block(
      `Fusos horários incompatíveis para comparação (${input.current.timezone} vs. ${input.previous.timezone}).`,
    );
  }

  if (!input.current.isComplete || !input.previous.isComplete) {
    return block(
      "Comparação bloqueada porque um dos períodos está incompleto ou em andamento.",
    );
  }

  if (
    input.current.objectId &&
    input.previous.objectId &&
    input.current.objectId !== input.previous.objectId
  ) {
    return block(
      "Comparação bloqueada: os períodos pertencem a objetos diferentes.",
    );
  }

  if (
    input.current.currency &&
    input.previous.currency &&
    input.current.currency.toUpperCase() !== input.previous.currency.toUpperCase()
  ) {
    return block(
      `Comparação bloqueada: moedas diferentes (${input.current.currency} vs. ${input.previous.currency}).`,
    );
  }

  return {
    comparable: true,
    periodLabel,
    previousPeriodLabel: input.previous.label,
    timezone,
    comparisonWindowDays,
    isPartialPeriod: isPartial,
    attributionLagWarning,
    budgetChangeNote,
    reasonIfUnavailable: null,
    deltas: [
      computeDelta("Investimento", input.current.spend, input.previous.spend),
      computeDelta("Compras aprovadas", input.current.purchases, input.previous.purchases),
      computeDelta("CPA", input.current.cpa, input.previous.cpa),
      computeDelta("ROAS líquido", input.current.roas, input.previous.roas),
      computeDelta("Lucro estimado", input.current.profit, input.previous.profit),
    ],
  };
}

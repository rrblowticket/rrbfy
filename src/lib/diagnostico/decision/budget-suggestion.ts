import {
  computeBudgetDiff,
  formatMoneyForCurrency,
  getCurrencyFactor,
  resolveMetaBudgetOwnership,
  type MetaBudgetPeriod,
  type MetaBudgetStrategy,
  type MetaObjectLevel,
} from "@/lib/meta/management";

export type DecisionBudgetInput = {
  objectType: MetaObjectLevel;
  objectId: string;
  objectName: string;
  accountId: string;
  /** Official ISO currency returned by Meta — MUST be null/undefined if unknown! */
  currency: string | null | undefined;
  configuredStatus: string;
  effectiveStatus: string;
  dailyBudgetMinor?: string | number | null;
  lifetimeBudgetMinor?: string | number | null;
  parentCampaign?: {
    id: string;
    name: string;
    dailyBudgetMinor?: string | number | null;
    lifetimeBudgetMinor?: string | number | null;
  } | null;
};

export type BudgetSuggestionResult = {
  available: boolean;
  strategy: MetaBudgetStrategy;
  budgetPeriod: MetaBudgetPeriod | null;
  currency: string | null;
  targetLevel: "campaign" | "adset" | null;
  targetObjectId: string | null;
  targetObjectName: string | null;
  currentBudgetMajor: number | null;
  suggestedBudgetMajor: number | null;
  absDiff: number | null;
  pctDiff: number | null;
  formattedCurrent: string;
  formattedSuggested: string;
  formattedDiff: string;
  reason: string;
};

const KNOWN_REAL_CURRENCIES = new Set<string>([
  "BRL", "USD", "EUR", "GBP", "CAD", "AUD", "NZD", "CHF", "JPY", "KRW",
  "MXN", "ARS", "CLP", "COP", "PEN", "UYU", "PYG", "BOB", "CRC", "DOP",
  "GTQ", "HNL", "NIO", "PAB", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF",
  "RON", "TRY", "ZAR", "INR", "IDR", "MYR", "PHP", "SGD", "THB", "VND",
  "HKD", "TWD", "CNY", "AED", "SAR", "ILS", "NGN", "KES", "EGP",
]);

export function isSupportedIsoCurrency(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  if (!KNOWN_REAL_CURRENCIES.has(code)) return null;
  try {
    // Double-check runtime Intl support
    const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: code });
    if (fmt.resolvedOptions().currency !== code) return null;
    return code;
  } catch {
    return null;
  }
}

function roundToCurrencyUnit(value: number, currency: string): number {
  const factor = getCurrencyFactor(currency);
  return Math.round(value * factor) / factor;
}

/**
 * Reuses `resolveMetaBudgetOwnership` from RRBfy Mobile to suggest
 * safe, read-only budget adjustments without EVER mutating Meta Graph API,
 * confusing lifetime vs daily budgets, mixing currencies, inventing minimum
 * budgets, or allowing rounding to reverse an increase/decrease action.
 */
export function buildBudgetSuggestion(input: {
  budget: DecisionBudgetInput | null | undefined;
  action: "increase" | "decrease" | "hold" | "none";
  adjustmentPct: number;
  expectedCurrency?: string | null;
  cooldownActive?: boolean;
  cooldownHours?: number;
}): BudgetSuggestionResult {
  const unavailable = (
    reason: string,
    partial?: Partial<BudgetSuggestionResult>,
  ): BudgetSuggestionResult => ({
    available: false,
    strategy: "unknown",
    budgetPeriod: null,
    currency: null,
    targetLevel: null,
    targetObjectId: null,
    targetObjectName: null,
    currentBudgetMajor: null,
    suggestedBudgetMajor: null,
    absDiff: null,
    pctDiff: null,
    formattedCurrent: "—",
    formattedSuggested: "—",
    formattedDiff: "—",
    reason,
    ...partial,
  });

  const b = input.budget;
  if (!b) {
    return unavailable(
      "Orçamento real não informado para este objeto; sugestão monetária indisponível.",
    );
  }

  const verifiedCurrency = isSupportedIsoCurrency(b.currency);
  if (!verifiedCurrency) {
    return unavailable(
      "Moeda oficial da conta desconhecida ou inválida. Não calculamos sugestão monetária sem moeda ISO válida confirmada.",
    );
  }

  if (input.expectedCurrency) {
    const exp = isSupportedIsoCurrency(input.expectedCurrency);
    if (!exp || exp !== verifiedCurrency) {
      return unavailable(
        `Moedas incompatíveis (${verifiedCurrency} vs. ${input.expectedCurrency}). Não misturamos moedas sem conversão válida.`,
        { currency: verifiedCurrency },
      );
    }
  }

  const inspected = resolveMetaBudgetOwnership({
    objectType: b.objectType,
    objectId: b.objectId,
    objectName: b.objectName,
    accountId: b.accountId,
    currency: verifiedCurrency,
    configuredStatus: b.configuredStatus,
    effectiveStatus: b.effectiveStatus,
    dailyBudget: b.dailyBudgetMinor ?? null,
    lifetimeBudget: b.lifetimeBudgetMinor ?? null,
    parentCampaign: b.parentCampaign
      ? {
          id: b.parentCampaign.id,
          name: b.parentCampaign.name,
          dailyBudget: b.parentCampaign.dailyBudgetMinor ?? null,
          lifetimeBudget: b.parentCampaign.lifetimeBudgetMinor ?? null,
        }
      : null,
  });

  if (inspected.strategy === "unknown") {
    return unavailable(
      inspected.reason || "Estratégia de orçamento (CBO/ABO) não identificada com segurança.",
      { currency: verifiedCurrency },
    );
  }

  const targetLevel: "campaign" | "adset" | null =
    inspected.strategy === "CBO"
      ? "campaign"
      : inspected.strategy === "ABO" && b.objectType === "adset"
        ? "adset"
        : null;

  const currentMajor =
    inspected.editable && inspected.currentBudgetMajor !== null
      ? roundToCurrencyUnit(inspected.currentBudgetMajor, verifiedCurrency)
      : inspected.strategy === "CBO" && inspected.parentBudgetMajor !== null
        ? roundToCurrencyUnit(inspected.parentBudgetMajor ?? 0, verifiedCurrency)
        : null;

  const period: MetaBudgetPeriod | null =
    inspected.budgetPeriod ?? inspected.parentBudgetPeriod ?? null;

  const targetObjectId =
    inspected.strategy === "CBO" && b.objectType === "adset"
      ? (inspected.parentCampaignId ?? null)
      : b.objectType === "campaign" && inspected.strategy === "CBO"
        ? b.objectId
        : b.objectType === "adset" && inspected.strategy === "ABO"
          ? b.objectId
          : null;

  const targetObjectName =
    inspected.strategy === "CBO" && b.objectType === "adset"
      ? (inspected.parentCampaignName ?? "Campanha superior")
      : b.objectName;

  if (inspected.strategy === "CBO" && b.objectType === "adset") {
    const parentMajor =
      inspected.parentBudgetMajor != null
        ? roundToCurrencyUnit(inspected.parentBudgetMajor, verifiedCurrency)
        : null;
    return unavailable(
      "Orçamento gerenciado no nível de campanha (CBO). Não geramos sugestão monetária para o orçamento da campanha usando apenas o recorte de um conjunto — analise a campanha inteira.",
      {
        strategy: "CBO",
        budgetPeriod: period,
        currency: verifiedCurrency,
        targetLevel: "campaign",
        targetObjectId,
        targetObjectName,
        currentBudgetMajor: parentMajor,
        formattedCurrent:
          parentMajor !== null ? formatMoneyForCurrency(parentMajor, verifiedCurrency) : "—",
        formattedSuggested: "—",
      },
    );
  }

  if (currentMajor === null || currentMajor <= 0 || period === null || targetLevel === null) {
    return unavailable(
      inspected.reason ||
        "Orçamento gerenciado em outro nível hierárquico; ajuste diretamente no nível responsável.",
      {
        strategy: inspected.strategy,
        budgetPeriod: period,
        currency: verifiedCurrency,
        targetLevel,
        targetObjectId,
        targetObjectName,
      },
    );
  }

  if (period === "lifetime") {
    return unavailable(
      "Orçamento vitalício detectado. Não aplicamos aumento/redução percentual de orçamento diário sobre verba vitalícia — revise o saldo e a data de término manualmente.",
      {
        strategy: inspected.strategy,
        budgetPeriod: "lifetime",
        currency: verifiedCurrency,
        targetLevel,
        targetObjectId,
        targetObjectName,
        currentBudgetMajor: currentMajor,
        formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
        formattedSuggested: "Revisão manual",
      },
    );
  }

  if (input.cooldownActive && (input.action === "increase" || input.action === "decrease")) {
    return {
      available: true,
      strategy: inspected.strategy,
      budgetPeriod: "daily",
      currency: verifiedCurrency,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      suggestedBudgetMajor: currentMajor,
      absDiff: 0,
      pctDiff: 0,
      formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
      formattedSuggested: formatMoneyForCurrency(currentMajor, verifiedCurrency),
      formattedDiff: formatMoneyForCurrency(0, verifiedCurrency),
      reason: `Intervalo mínimo recomendado entre alterações (${input.cooldownHours ?? 48}h) ainda em andamento. Aguarde antes de alterar novamente.`,
    };
  }

  if (input.action === "hold" || input.action === "none") {
    return {
      available: true,
      strategy: inspected.strategy,
      budgetPeriod: "daily",
      currency: verifiedCurrency,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      suggestedBudgetMajor: currentMajor,
      absDiff: 0,
      pctDiff: 0,
      formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
      formattedSuggested: formatMoneyForCurrency(currentMajor, verifiedCurrency),
      formattedDiff: formatMoneyForCurrency(0, verifiedCurrency),
      reason: `Manter orçamento diário atual (${inspected.strategy}) até nova janela de avaliação.`,
    };
  }

  const pct = Number.isFinite(input.adjustmentPct)
    ? Math.max(0, Math.min(100, input.adjustmentPct))
    : 0;
  if (pct <= 0) {
    return unavailable("Percentual de ajuste inválido para sugestão de orçamento.", {
      strategy: inspected.strategy,
      budgetPeriod: "daily",
      currency: verifiedCurrency,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
    });
  }

  // Exact percentage math rounded to the currency's real minor unit — NO invented R$ 1,00 floor!
  const rawNext =
    input.action === "increase"
      ? currentMajor * (1 + pct / 100)
      : currentMajor * (1 - pct / 100);
  const suggestedMajor = roundToCurrencyUnit(rawNext, verifiedCurrency);

  // Guard: rounding must NEVER contradict or erase the requested direction!
  if (
    suggestedMajor <= 0 ||
    (input.action === "decrease" && suggestedMajor >= currentMajor) ||
    (input.action === "increase" && suggestedMajor <= currentMajor)
  ) {
    return unavailable(
      `O ajuste de ${pct}% sobre ${formatMoneyForCurrency(currentMajor, verifiedCurrency)} não produz um valor válido e consistente na menor unidade da moeda (${verifiedCurrency}).`,
      {
        strategy: inspected.strategy,
        budgetPeriod: "daily",
        currency: verifiedCurrency,
        targetLevel,
        targetObjectId,
        targetObjectName,
        currentBudgetMajor: currentMajor,
        formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
      },
    );
  }

  const diff = computeBudgetDiff(currentMajor, suggestedMajor);
  const sign = diff.absDiff > 0 ? "+" : "";
  const pctLabel =
    diff.pctDiff !== null ? ` (${sign}${diff.pctDiff.toFixed(1).replace(".", ",")}%)` : "";

  return {
    available: true,
    strategy: inspected.strategy,
    budgetPeriod: "daily",
    currency: verifiedCurrency,
    targetLevel,
    targetObjectId,
    targetObjectName,
    currentBudgetMajor: currentMajor,
    suggestedBudgetMajor: suggestedMajor,
    absDiff: diff.absDiff,
    pctDiff: diff.pctDiff,
    formattedCurrent: formatMoneyForCurrency(currentMajor, verifiedCurrency),
    formattedSuggested: formatMoneyForCurrency(suggestedMajor, verifiedCurrency),
    formattedDiff: `${sign}${formatMoneyForCurrency(diff.absDiff, verifiedCurrency)}${pctLabel}`,
    reason: `Sugestão apenas consultiva no nível de ${targetLevel === "campaign" ? "campanha (CBO)" : "conjunto (ABO)"} — nenhuma alteração é executada automaticamente na Meta.`,
  };
}

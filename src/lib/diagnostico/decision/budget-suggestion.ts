import {
  computeBudgetDiff,
  formatMoneyForCurrency,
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

const ISO_CURRENCY_RE = /^[A-Z]{3}$/;

/**
 * Reuses `resolveMetaBudgetOwnership` from RRBfy Mobile to suggest
 * safe, read-only budget adjustments without EVER mutating Meta Graph API
 * or confusing lifetime vs daily budgets or missing currency.
 */
export function buildBudgetSuggestion(input: {
  budget: DecisionBudgetInput | null | undefined;
  action: "increase" | "decrease" | "hold" | "none";
  adjustmentPct: number;
  cooldownActive?: boolean;
  cooldownHours?: number;
}): BudgetSuggestionResult {
  const b = input.budget;
  if (!b) {
    return {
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
      reason: "Orçamento real não informado para este objeto; sugestão monetária indisponível.",
    };
  }

  const rawCur = typeof b.currency === "string" ? b.currency.trim().toUpperCase() : "";
  if (!ISO_CURRENCY_RE.test(rawCur)) {
    return {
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
      reason:
        "Moeda oficial da conta desconhecida ou ausente. Não calculamos sugestão monetária sem moeda confirmada.",
    };
  }

  const inspected = resolveMetaBudgetOwnership({
    objectType: b.objectType,
    objectId: b.objectId,
    objectName: b.objectName,
    accountId: b.accountId,
    currency: rawCur,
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
    return {
      available: false,
      strategy: "unknown",
      budgetPeriod: null,
      currency: rawCur,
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
      reason:
        inspected.reason ||
        "Estratégia de orçamento (CBO/ABO) não identificada com segurança.",
    };
  }

  // Resolve exact owner target (campaign for CBO, adset for ABO)
  const targetLevel: "campaign" | "adset" | null =
    inspected.strategy === "CBO"
      ? "campaign"
      : inspected.strategy === "ABO" && b.objectType === "adset"
        ? "adset"
        : null;

  const currentMajor =
    inspected.editable && inspected.currentBudgetMajor !== null
      ? inspected.currentBudgetMajor
      : inspected.strategy === "CBO" && inspected.parentBudgetMajor
        ? inspected.parentBudgetMajor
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

  if (currentMajor === null || period === null || targetLevel === null) {
    return {
      available: false,
      strategy: inspected.strategy,
      budgetPeriod: period,
      currency: rawCur,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: null,
      suggestedBudgetMajor: null,
      absDiff: null,
      pctDiff: null,
      formattedCurrent: "—",
      formattedSuggested: "—",
      formattedDiff: "—",
      reason:
        inspected.reason ||
        "Orçamento gerenciado em outro nível hierárquico; ajuste diretamente no nível responsável.",
    };
  }

  // Never compute daily-style percentage scaling blindly on lifetime budgets!
  if (period === "lifetime") {
    return {
      available: false,
      strategy: inspected.strategy,
      budgetPeriod: "lifetime",
      currency: rawCur,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      suggestedBudgetMajor: null,
      absDiff: null,
      pctDiff: null,
      formattedCurrent: formatMoneyForCurrency(currentMajor, rawCur),
      formattedSuggested: "Revisão manual",
      formattedDiff: "—",
      reason:
        "Orçamento vitalício detectado. Não aplicamos aumento/redução percentual automática de orçamento diário sobre verba vitalícia — revise o saldo e a data de término manualmente.",
    };
  }

  if (input.cooldownActive && (input.action === "increase" || input.action === "decrease")) {
    return {
      available: true,
      strategy: inspected.strategy,
      budgetPeriod: "daily",
      currency: rawCur,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      suggestedBudgetMajor: currentMajor,
      absDiff: 0,
      pctDiff: 0,
      formattedCurrent: formatMoneyForCurrency(currentMajor, rawCur),
      formattedSuggested: formatMoneyForCurrency(currentMajor, rawCur),
      formattedDiff: formatMoneyForCurrency(0, rawCur),
      reason: `Intervalo mínimo recomendado entre alterações (${input.cooldownHours ?? 48}h) ainda em andamento. Aguarde antes de alterar novamente.`,
    };
  }

  if (input.action === "hold" || input.action === "none") {
    return {
      available: true,
      strategy: inspected.strategy,
      budgetPeriod: "daily",
      currency: rawCur,
      targetLevel,
      targetObjectId,
      targetObjectName,
      currentBudgetMajor: currentMajor,
      suggestedBudgetMajor: currentMajor,
      absDiff: 0,
      pctDiff: 0,
      formattedCurrent: formatMoneyForCurrency(currentMajor, rawCur),
      formattedSuggested: formatMoneyForCurrency(currentMajor, rawCur),
      formattedDiff: formatMoneyForCurrency(0, rawCur),
      reason: `Manter orçamento diário atual (${inspected.strategy}) até nova janela de avaliação.`,
    };
  }

  const pct = Math.max(0, Math.min(100, input.adjustmentPct));
  const rawNext =
    input.action === "increase"
      ? currentMajor * (1 + pct / 100)
      : Math.max(1, currentMajor * (1 - pct / 100));
  const suggestedMajor = Math.round(rawNext * 100) / 100;
  const diff = computeBudgetDiff(currentMajor, suggestedMajor);
  const sign = diff.absDiff > 0 ? "+" : "";
  const pctLabel =
    diff.pctDiff !== null ? ` (${sign}${diff.pctDiff.toFixed(1).replace(".", ",")}%)` : "";

  return {
    available: true,
    strategy: inspected.strategy,
    budgetPeriod: "daily",
    currency: rawCur,
    targetLevel,
    targetObjectId,
    targetObjectName,
    currentBudgetMajor: currentMajor,
    suggestedBudgetMajor: suggestedMajor,
    absDiff: diff.absDiff,
    pctDiff: diff.pctDiff,
    formattedCurrent: formatMoneyForCurrency(currentMajor, rawCur),
    formattedSuggested: formatMoneyForCurrency(suggestedMajor, rawCur),
    formattedDiff: `${sign}${formatMoneyForCurrency(diff.absDiff, rawCur)}${pctLabel}`,
    reason: `Sugestão apenas consultiva no nível de ${targetLevel === "campaign" ? "campanha (CBO)" : "conjunto (ABO)"} — nenhuma alteração é executada automaticamente na Meta.`,
  };
}

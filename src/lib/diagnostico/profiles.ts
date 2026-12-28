import { lowTicketInputs } from "./low-ticket";
import { roundDecimal, roundMoney, safeRatio } from "./math";
import type {
  DiagnosticBenchmarks,
  DiagnosticSufficiency,
  ProductFinancialEconomics,
  ProductFinancialProfileInput,
} from "./types";

export const DEFAULT_BENCHMARKS: DiagnosticBenchmarks = {
  cpmWarnHigh: 35,
  cpmBadHigh: 55,
  ctrLinkWarnLow: 1.2,
  ctrLinkBadLow: 0.7,
  ctrOutboundWarnLow: 0.9,
  connectRateWarnLow: 70,
  connectRateBadLow: 55,
  hookRateWarnLow: 25,
  holdRateWarnLow: 15,
  pageToIcWarnLow: 8,
  icToPurchaseWarnLow: 25,
  roasGood: 2.0,
  frequencyFatigueHigh: 2.5,
  ctrFatigueMinPct: 0.9,
};

export const DEFAULT_SUFFICIENCY: DiagnosticSufficiency = {
  minImpressionsForRate: 1000,
  minClicksForConnect: 100,
  minLpvForCheckout: 100,
  minCheckoutsForSales: 20,
  minSpendFactorOfCpa: 1.5,
  minDeliveryDays: 3,
};

export const DEFAULT_FINANCIAL_PROFILE: ProductFinancialProfileInput = {
  productKey: "default",
  productName: "Produto padrão do dashboard",
  externalProductId: null,
  offerCodes: [],
  planPrices: [],
  netRevenuePerOrder: null,
  targetMarginPct: 20,
  additionalVariableCost: 0,
  mediaCostMultiplier: 1,
  cpaTarget: null,
  adTestLimit: null,
  campaignTestLimit: null,
  limitIsMediaOnly: true,
  attributionWindowDays: 7,
  lossTolerance: 0,
  commercialCoverageStart: null,
  isReferenceActivated: false,
  referenceNotes: null,
  benchmarks: { ...DEFAULT_BENCHMARKS },
  sufficiency: { ...DEFAULT_SUFFICIENCY },
};

/**
 * Unactivated templates reserved as explicit user opt-in presets only.
 * Never auto-matched or coupled without explicit dashboard user confirmation.
 */
export const REFERENCE_TEMPLATES: Record<
  "renave_na_pratica" | "carro_usado_sem_cilada",
  Omit<ProductFinancialProfileInput, "dashboardId" | "id">
> = {
  renave_na_pratica: {
    productKey: "renave_na_pratica",
    productName: "Renave na Prática",
    externalProductId: null,
    offerCodes: [],
    planPrices: [47, 97],
    netRevenuePerOrder: null,
    targetMarginPct: 25,
    additionalVariableCost: 0,
    mediaCostMultiplier: 1,
    cpaTarget: null,
    adTestLimit: null,
    campaignTestLimit: null,
    limitIsMediaOnly: true,
    attributionWindowDays: 7,
    lossTolerance: 0,
    commercialCoverageStart: null,
    isReferenceActivated: false,
    referenceNotes:
      "Template de referência opcional para Renave na Prática. Informe sua receita líquida média (L) pós-taxas da Hotmart e confirme para ativar.",
    benchmarks: { ...DEFAULT_BENCHMARKS },
    sufficiency: { ...DEFAULT_SUFFICIENCY },
  },
  carro_usado_sem_cilada: {
    productKey: "carro_usado_sem_cilada",
    productName: "Carro Usado Sem Cilada",
    externalProductId: null,
    offerCodes: [],
    planPrices: [37, 67, 97],
    netRevenuePerOrder: null,
    targetMarginPct: 25,
    additionalVariableCost: 0,
    mediaCostMultiplier: 1,
    cpaTarget: null,
    adTestLimit: null,
    campaignTestLimit: null,
    limitIsMediaOnly: true,
    attributionWindowDays: 7,
    lossTolerance: 0,
    commercialCoverageStart: null,
    isReferenceActivated: false,
    referenceNotes:
      "Template de referência opcional para Carro Usado Sem Cilada. Totalmente isolado por dashboard; informe sua receita líquida (L) e confirme para ativar.",
    benchmarks: { ...DEFAULT_BENCHMARKS },
    sufficiency: { ...DEFAULT_SUFFICIENCY },
  },
};

export function normalizeProfile(
  partial?: Partial<ProductFinancialProfileInput> | null,
): ProductFinancialProfileInput {
  if (!partial) {
    return {
      ...DEFAULT_FINANCIAL_PROFILE,
      benchmarks: { ...DEFAULT_BENCHMARKS },
      sufficiency: { ...DEFAULT_SUFFICIENCY },
    };
  }
  return {
    ...DEFAULT_FINANCIAL_PROFILE,
    ...partial,
    offerCodes: Array.isArray(partial.offerCodes) ? partial.offerCodes : [],
    planPrices: Array.isArray(partial.planPrices) ? partial.planPrices : [],
    netRevenuePerOrder:
      partial.netRevenuePerOrder !== undefined && partial.netRevenuePerOrder !== null
        ? Number(partial.netRevenuePerOrder)
        : null,
    targetMarginPct:
      partial.targetMarginPct !== undefined && partial.targetMarginPct !== null
        ? Number(partial.targetMarginPct)
        : 20,
    additionalVariableCost: Number(partial.additionalVariableCost ?? 0),
    mediaCostMultiplier: Math.max(1, Number(partial.mediaCostMultiplier ?? 1) || 1),
    cpaTarget:
      partial.cpaTarget !== undefined && partial.cpaTarget !== null && Number(partial.cpaTarget) > 0
        ? Number(partial.cpaTarget)
        : null,
    adTestLimit:
      partial.adTestLimit !== undefined &&
      partial.adTestLimit !== null &&
      Number(partial.adTestLimit) > 0
        ? Number(partial.adTestLimit)
        : null,
    campaignTestLimit:
      partial.campaignTestLimit !== undefined &&
      partial.campaignTestLimit !== null &&
      Number(partial.campaignTestLimit) > 0
        ? Number(partial.campaignTestLimit)
        : null,
    limitIsMediaOnly: partial.limitIsMediaOnly !== false,
    attributionWindowDays: Math.max(1, Math.min(30, Number(partial.attributionWindowDays ?? 7) || 7)),
    lossTolerance: Math.max(0, Number(partial.lossTolerance ?? 0)),
    isReferenceActivated: partial.isReferenceActivated !== false,
    benchmarks: {
      ...DEFAULT_BENCHMARKS,
      ...(partial.benchmarks ?? {}),
    },
    sufficiency: {
      ...DEFAULT_SUFFICIENCY,
      ...(partial.sufficiency ?? {}),
    },
  };
}

/**
 * Exact Section 6 Unit Economics:
 * - B: Gross or observed order base
 * - L: Net unit revenue (post checkout fees)
 * - C: Additional variable cost per order
 * - F: Media cost multiplier (>= 1, e.g. 1.1215 for FX/tax)
 * - m: Target margin fraction (0..1)
 *
 * CPA_break_even = (L - C) / F
 * CPA_target = (L * (1 - m) - C) / F
 * ROAS_break_even = L / CPA_break_even
 * ROAS_target = L / CPA_target
 * Contribution = Receita_Liquida - (C * vendas) - (Spend * F)
 */
export function computeProductEconomics(
  rawProfile: Partial<ProductFinancialProfileInput> | null | undefined,
  totalMediaSpend: number,
  totalNetRevenue: number,
  totalApprovedCheckouts: number,
  observedAvgGrossOrder: number | null,
  observedAvgNetOrder: number | null,
): ProductFinancialEconomics {
  const profile = normalizeProfile(rawProfile);
  const C = Math.max(0, profile.additionalVariableCost);
  const F = Math.max(1, profile.mediaCostMultiplier || 1);
  const mPct = Math.max(0, Math.min(99, profile.targetMarginPct));
  const m = mPct / 100;

  const lowTicket = lowTicketInputs(profile, totalApprovedCheckouts, observedAvgGrossOrder, observedAvgNetOrder);
  const netUnitRevenueL = lowTicket ? lowTicket.receipt :
    profile.netRevenuePerOrder ?? (observedAvgNetOrder !== null && observedAvgNetOrder >= 0 ? observedAvgNetOrder : null);
  const ticketBaseB = lowTicket ? lowTicket.ticket :
    observedAvgGrossOrder ?? (profile.planPrices.length ? profile.planPrices.reduce((a, b) => a+b, 0)/profile.planPrices.length : netUnitRevenueL);

  const isPartialCostMode = C === 0 && F === 1;

  let isUnviable = false;
  let unviableReason: string | null = null;
  let cpaBreakEven: number | null = null;
  let cpaTargetFormula: number | null = null;

  if (netUnitRevenueL !== null) {
    const marginBeforeMedia = netUnitRevenueL - C;
    const targetBeforeMedia = netUnitRevenueL * (1 - m) - C;

    if (netUnitRevenueL <= 0 || marginBeforeMedia <= 0) {
      isUnviable = true;
      unviableReason =
        "Custo variável adicional (C) é maior ou igual à receita líquida unitária (L). Operação inviável no preço atual.";
    } else {
      cpaBreakEven = marginBeforeMedia / F;
      if (targetBeforeMedia <= 0) {
        isUnviable = true;
        unviableReason = `Margem desejada (${roundDecimal(mPct, 1)}%) somada ao custo variável C ultrapassa a receita líquida unitária (L). Reduza a margem desejada ou o custo variável.`;
      } else {
        cpaTargetFormula = targetBeforeMedia / F;
      }
    }
  }

  let cpaTarget: number | null = null;
  let cpaTargetSource: ProductFinancialEconomics["cpaTargetSource"] = "unavailable";

  if (!isUnviable && cpaTargetFormula !== null) {
    cpaTarget = Math.min(cpaTargetFormula, profile.cpaTarget ?? Infinity, lowTicket?.amounts.cpaIdeal ?? Infinity);
    cpaTargetSource = profile.cpaTarget !== null && profile.cpaTarget <= cpaTargetFormula ? "custom_override" : "formula";
  } else if (!lowTicket && !isUnviable && profile.cpaTarget && profile.cpaTarget > 0) {
    cpaTarget = profile.cpaTarget;
    cpaTargetSource = "custom_override";
  }
  // Observed RRBfy ROAS is net revenue / media spend, not gross revenue.
  const roasBreakEven = safeRatio(netUnitRevenueL, cpaBreakEven);
  const roasTarget = safeRatio(netUnitRevenueL, cpaTarget);

  const adTestLimitIsSuggested = !(profile.adTestLimit && profile.adTestLimit > 0);
  const adTestLimitEffective = !adTestLimitIsSuggested
    ? profile.adTestLimit
    : cpaTarget !== null
      ? roundMoney(cpaTarget * 1.5)
      : cpaBreakEven !== null
        ? roundMoney(cpaBreakEven)
        : null;

  const campaignTestLimitIsSuggested = !(
    profile.campaignTestLimit && profile.campaignTestLimit > 0
  );
  const campaignTestLimitEffective = !campaignTestLimitIsSuggested
    ? profile.campaignTestLimit
    : cpaTarget !== null
      ? roundMoney(cpaTarget * 3)
      : cpaBreakEven !== null
        ? roundMoney(cpaBreakEven * 2)
        : null;

  const totalEffectiveMediaCost = roundMoney(totalMediaSpend * F);
  const totalVariableCosts = roundMoney(totalApprovedCheckouts * C);

  const hasActivity = totalMediaSpend > 0 || totalNetRevenue > 0;
  const contributionResult = hasActivity
    ? roundMoney(totalNetRevenue - totalVariableCosts - totalEffectiveMediaCost)
    : null;

  const realizedMarginPct =
    totalNetRevenue > 0 && contributionResult !== null
      ? roundDecimal((contributionResult / totalNetRevenue) * 100, 2)
      : null;

  const realizedRoi =
    totalEffectiveMediaCost > 0 && contributionResult !== null
      ? roundDecimal(contributionResult / totalEffectiveMediaCost, 2)
      : null;

  let marginStatus: ProductFinancialEconomics["marginStatus"] = "no_revenue";
  if (isUnviable) {
    marginStatus = "unviable";
  } else if (totalApprovedCheckouts === 0 || totalNetRevenue <= 0) {
    marginStatus = "no_revenue";
  } else if (realizedMarginPct !== null && realizedMarginPct >= mPct) {
    marginStatus = "above_target";
  } else if (contributionResult !== null && contributionResult >= 0) {
    marginStatus = "between_target_and_breakeven";
  } else {
    marginStatus = "below_breakeven";
  }

  return {
    productKey: profile.productKey,
    productName: profile.productName,
    ticketBaseB: ticketBaseB !== null ? roundMoney(ticketBaseB) : null,
    netUnitRevenueL: netUnitRevenueL !== null ? roundMoney(netUnitRevenueL) : null,
    additionalVariableCostC: roundMoney(C),
    mediaCostMultiplierF: F,
    targetMarginFractionM: m,
    targetMarginPct: mPct,
    isPartialCostMode,
    isUnviable,
    unviableReason,
    cpaBreakEven: cpaBreakEven !== null ? roundMoney(cpaBreakEven) : null,
    cpaTarget: cpaTarget !== null ? roundMoney(cpaTarget) : null,
    cpaTargetSource,
    roasBreakEven: roasBreakEven !== null ? roundDecimal(roasBreakEven, 2) : null,
    roasTarget: roasTarget !== null ? roundDecimal(roasTarget, 2) : null,
    adTestLimitEffective,
    adTestLimitIsSuggested,
    campaignTestLimitEffective,
    campaignTestLimitIsSuggested,
    limitIsMediaOnly: profile.limitIsMediaOnly,
    totalMediaSpend: roundMoney(totalMediaSpend),
    totalEffectiveMediaCost,
    totalNetRevenue: roundMoney(totalNetRevenue),
    totalVariableCosts,
    contributionResult,
    realizedMarginPct,
    realizedRoi,
    marginStatus,
  };
}


import { rootCheckoutKey } from "@/lib/webhooks/normalize";

export type DataSourceMode = "manual" | "observed";
export type MetricClassification = "healthy" | "attention" | "critical" | "undefined";

export type BaselineParams = {
  /** CPV máximo como % do ticket (padrão: 5%) */
  cpvMaxPercent: number;
  /** CPI máximo como % do ticket (padrão: 25%) */
  cpiMaxPercent: number;
  /** CPA ideal como % do ticket (padrão: 35%) */
  cpaIdealPercent: number;
  /** CPA aceitável como % do ticket (padrão: 50%) */
  cpaAcceptablePercent: number;
  /** CPA em atenção como % do ticket (padrão: 65%) */
  cpaAttentionPercent: number;
  /** Orçamento de referência por conjunto como % do ticket (padrão: 45%) */
  adsetBudgetPercent: number;
};

export type MetricThresholds = {
  /** CPM (em moeda da conta): saudável < 25, atenção 25–50, crítico > 50 */
  cpmHealthyMax: number;
  cpmAttentionMax: number;
  /** CPV (% do ticket): saudável < 5%, atenção 5–8%, crítico > 8% */
  cpvHealthyMaxPercent: number;
  cpvAttentionMaxPercent: number;
  /** Connect Rate (%): saudável > 90%, atenção 80–90%, crítico < 80% */
  connectRateHealthyMin: number;
  connectRateAttentionMin: number;
  /** Página -> Checkout (%): saudável > 20%, atenção 8–20%, crítico < 8% */
  pageToCheckoutHealthyMin: number;
  pageToCheckoutAttentionMin: number;
  /** Página -> Compra (%): saudável > 10%, atenção 3–10%, crítico < 3% */
  pageToPurchaseHealthyMin: number;
  pageToPurchaseAttentionMin: number;
  /** Conversão Checkout (%): saudável > 35%, atenção 10–35%, crítico < 10% */
  checkoutConvHealthyMin: number;
  checkoutConvAttentionMin: number;
  /** Conversão Order Bump (%): saudável > 20%, atenção 10–20%, crítico < 10% */
  orderBumpConvHealthyMin: number;
  orderBumpConvAttentionMin: number;
  /**
   * ROAS (múltiplo): saudável > 1,8x, atenção 1,4x a 1,8x, crítico < 1,2x.
   * Por padrão, valores >= 1,2x e < 1,4x ficam em "undefined" (faixa não definida)
   * até o usuário optar por defini-la em `roasGapClassification`.
   */
  roasHealthyMin: number;
  roasAttentionMin: number;
  roasCriticalMax: number;
  roasGapClassification: MetricClassification;
};

export type IntelligenceOfferConfig = {
  id?: string;
  dashboardId?: string;
  offerName: string;
  linkedProductName: string | null;
  salesPlatform: string;
  adAccountId: string | null;
  currency: string;
  dataSource: DataSourceMode;
  mainPrice: number;
  estimatedAvgTicket: number;
  netPercent: number;
  revenueIsAlreadyNet: boolean;
  platformFeePercent: number;
  platformFeeFixed: number;
  taxPercent: number;
  otherCostPerSale: number;
  desiredMarginPercent: number;
  testSpendLimit: number;
  minDataSpend: number;
  minDataClicks: number;
  minDataPurchases: number;
  baselineParams: BaselineParams;
  thresholds: MetricThresholds;
};

export type ObservedOrderInput = {
  external_order_id: string;
  platform?: string | null;
  product_name?: string | null;
  status: string;
  gross_amount: number | string | null;
  net_amount: number | string | null;
};

export type ObservedSalesMetrics = {
  approvedOrdersCount: number;
  approvedItemsCount: number;
  bumpItemsCount: number;
  refundedOrdersCount: number;
  disputedOrdersCount: number;
  chargebackOrdersCount: number;
  observedGrossAvgTicket: number | null;
  observedNetAvgTicket: number | null;
  observedOrderBumpRate: number | null;
  observedRefundRate: number | null;
  hasSufficientData: boolean;
};

export type OfferFinancialResult = {
  ticketSourceUsed: DataSourceMode;
  grossAvgTicket: number;
  deductionsBreakdown: {
    platformFee: number;
    taxes: number;
    otherCosts: number;
    commissionDiscount: number;
    avoidedDoubleDeduction: boolean;
  };
  /** Receita líquida por venda antes dos gastos com anúncios */
  netRevenueBeforeAds: number;
  /** CPA de equilíbrio (empate: lucro zero) — null se inviável */
  cpaBreakEven: number | null;
  /** CPA máximo para atingir a margem de lucro desejada — null se inviável */
  cpaMaxForMargin: number | null;
  /** CPA ideal de referência (prioriza viabilidade financeira sobre referência genérica) */
  cpaIdealReference: number | null;
  /** Origem do CPA ideal de referência */
  cpaIdealSource: "financial_viability" | "generic_baseline" | "unviable";
  /** ROAS de equilíbrio — null se inviável */
  roasBreakEven: number | null;
  /** ROAS necessário para atingir a margem desejada — null se inviável */
  roasForDesiredMargin: number | null;
  isViable: boolean;
  viabilityWarnings: string[];
  baseline: {
    cpvMax: number;
    cpiMax: number;
    cpaIdeal: number;
    cpaAcceptable: number;
    cpaAttention: number;
    referenceAdsetBudget: number;
  };
};

export const DEFAULT_BASELINE_PARAMS: BaselineParams = {
  cpvMaxPercent: 5,
  cpiMaxPercent: 25,
  cpaIdealPercent: 35,
  cpaAcceptablePercent: 50,
  cpaAttentionPercent: 65,
  adsetBudgetPercent: 45,
};

export const DEFAULT_METRIC_THRESHOLDS: MetricThresholds = {
  cpmHealthyMax: 25,
  cpmAttentionMax: 50,
  cpvHealthyMaxPercent: 5,
  cpvAttentionMaxPercent: 8,
  connectRateHealthyMin: 90,
  connectRateAttentionMin: 80,
  pageToCheckoutHealthyMin: 20,
  pageToCheckoutAttentionMin: 8,
  pageToPurchaseHealthyMin: 10,
  pageToPurchaseAttentionMin: 3,
  checkoutConvHealthyMin: 35,
  checkoutConvAttentionMin: 10,
  orderBumpConvHealthyMin: 20,
  orderBumpConvAttentionMin: 10,
  roasHealthyMin: 1.8,
  roasAttentionMin: 1.4,
  roasCriticalMax: 1.2,
  roasGapClassification: "undefined",
};

export function createDefaultOfferConfig(
  overrides?: Partial<IntelligenceOfferConfig>,
): IntelligenceOfferConfig {
  return {
    offerName: "Oferta Principal",
    linkedProductName: null,
    salesPlatform: "hotmart",
    adAccountId: null,
    currency: "BRL",
    dataSource: "manual",
    mainPrice: 27.9,
    estimatedAvgTicket: 35,
    netPercent: 100,
    revenueIsAlreadyNet: false,
    platformFeePercent: 9.9,
    platformFeeFixed: 1,
    taxPercent: 0,
    otherCostPerSale: 0,
    desiredMarginPercent: 20,
    testSpendLimit: 150,
    minDataSpend: 50,
    minDataClicks: 50,
    minDataPurchases: 5,
    baselineParams: { ...DEFAULT_BASELINE_PARAMS },
    thresholds: { ...DEFAULT_METRIC_THRESHOLDS },
    ...overrides,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeNonNegative(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n < 0 ? 0 : n;
}

/**
 * Calcula CPA observado. Nunca retorna 0 quando não há compras aprovadas.
 */
export function computeObservedCpa(
  spend: number | null | undefined,
  purchases: number | null | undefined,
): number | null {
  const s = Number(spend);
  const p = Number(purchases);
  if (!Number.isFinite(s) || s < 0 || !Number.isFinite(p) || p <= 0) {
    return null;
  }
  return round2(s / p);
}

/**
 * Consolida métricas observadas de vendas reais (agrupando order bumps sob o
 * pedido principal via `rootCheckoutKey`, e contabilizando reembolsos de forma
 * consistente sem distorcer o ticket médio).
 */
export function computeObservedOrderMetrics(
  orders: ObservedOrderInput[],
  minPurchasesForObserved = 5,
): ObservedSalesMetrics {
  const grouped = new Map<
    string,
    {
      approvedItems: number;
      grossSum: number;
      netSum: number;
      hasApproved: boolean;
      hasRefunded: boolean;
      hasDisputed: boolean;
      hasChargeback: boolean;
    }
  >();

  for (const order of orders) {
    const key =
      rootCheckoutKey(String(order.platform ?? "hotmart").toLowerCase(), order.external_order_id || "") ||
      order.external_order_id;
    if (!key) continue;
    let entry = grouped.get(key);
    if (!entry) {
      entry = {
        approvedItems: 0,
        grossSum: 0,
        netSum: 0,
        hasApproved: false,
        hasRefunded: false,
        hasDisputed: false,
        hasChargeback: false,
      };
      grouped.set(key, entry);
    }

    const st = String(order.status || "").toLowerCase();
    const gross = safeNonNegative(order.gross_amount, 0);
    const net = safeNonNegative(order.net_amount, 0);

    if (st === "approved") {
      entry.hasApproved = true;
      entry.approvedItems += 1;
      entry.grossSum += gross;
      entry.netSum += net > 0 ? net : gross;
    } else if (st === "refunded") {
      entry.hasRefunded = true;
    } else if (st === "disputed") {
      entry.hasDisputed = true;
    } else if (st === "chargeback") {
      entry.hasChargeback = true;
    }
  }

  let approvedOrdersCount = 0;
  let approvedItemsCount = 0;
  let bumpItemsCount = 0;
  let refundedOrdersCount = 0;
  let disputedOrdersCount = 0;
  let chargebackOrdersCount = 0;
  let totalApprovedGross = 0;
  let totalApprovedNet = 0;

  for (const entry of grouped.values()) {
    if (entry.hasApproved) {
      approvedOrdersCount += 1;
      approvedItemsCount += entry.approvedItems;
      bumpItemsCount += Math.max(0, entry.approvedItems - 1);
      totalApprovedGross += entry.grossSum;
      totalApprovedNet += entry.netSum;
    }
    if (entry.hasRefunded) refundedOrdersCount += 1;
    if (entry.hasDisputed) disputedOrdersCount += 1;
    if (entry.hasChargeback) chargebackOrdersCount += 1;
  }

  const totalFinalized =
    approvedOrdersCount + refundedOrdersCount + chargebackOrdersCount;

  return {
    approvedOrdersCount,
    approvedItemsCount,
    bumpItemsCount,
    refundedOrdersCount,
    disputedOrdersCount,
    chargebackOrdersCount,
    observedGrossAvgTicket:
      approvedOrdersCount > 0 ? round2(totalApprovedGross / approvedOrdersCount) : null,
    observedNetAvgTicket:
      approvedOrdersCount > 0 ? round2(totalApprovedNet / approvedOrdersCount) : null,
    observedOrderBumpRate:
      approvedOrdersCount > 0
        ? round2((bumpItemsCount / approvedOrdersCount) * 100)
        : null,
    observedRefundRate:
      totalFinalized > 0
        ? round2(((refundedOrdersCount + chargebackOrdersCount) / totalFinalized) * 100)
        : null,
    hasSufficientData: approvedOrdersCount >= Math.max(1, minPurchasesForObserved),
  };
}

/**
 * Calcula inteligência financeira e linha de base Low Ticket da oferta.
 *
 * Fórmulas documentadas:
 * - Receita bruta média por venda (G): usa ticket observado aprovado quando
 *   `dataSource === "observed"` e há volume mínimo; caso contrário usa
 *   `estimatedAvgTicket` (> 0) ou `mainPrice`.
 * - Receita líquida antes dos anúncios (N):
 *   - Se `revenueIsAlreadyNet === true`: evita descontos duplicados de taxas e
 *     impostos; aplica apenas `netPercent` (se < 100) e `otherCostPerSale`.
 *   - Se `revenueIsAlreadyNet === false`: desconta comissão (`1 - netPercent/100`),
 *     taxa percentual + fixa da plataforma, impostos (%) e outros custos fixos.
 * - CPA de equilíbrio = N (quando N > 0; senão null).
 * - CPA máximo para margem desejada M% = N - G * (M / 100) (quando > 0; senão null).
 * - ROAS de equilíbrio = G / N (quando N > 0 e G > 0; senão null).
 * - ROAS para margem desejada = G / CPA_max_margem (quando > 0 e G > 0; senão null).
 * - CPA ideal de referência: prioriza a viabilidade financeira real
 *   (`min(baseline.cpaIdeal, cpaMaxForMargin)`) em vez de apenas 35% do ticket.
 */
export function computeOfferFinancials(
  config: IntelligenceOfferConfig,
  observed?: ObservedSalesMetrics | null,
): OfferFinancialResult {
  const warnings: string[] = [];

  const useObserved =
    config.dataSource === "observed" &&
    Boolean(observed?.hasSufficientData) &&
    observed?.observedGrossAvgTicket !== null &&
    (observed?.observedGrossAvgTicket ?? 0) > 0;

  if (config.dataSource === "observed" && !useObserved) {
    warnings.push(
      `Volume mínimo de ${config.minDataPurchases} vendas aprovadas ainda não atingido; usando ticket manual como referência.`,
    );
  }

  const grossAvgTicket = useObserved
    ? (observed!.observedGrossAvgTicket as number)
    : config.estimatedAvgTicket > 0
      ? config.estimatedAvgTicket
      : config.mainPrice;

  if (grossAvgTicket <= 0) {
    warnings.push("Informe um preço principal ou ticket médio maior que zero.");
  }

  const netPct = Math.min(100, Math.max(0, safeNonNegative(config.netPercent, 100)));
  const platPct = Math.min(100, Math.max(0, safeNonNegative(config.platformFeePercent, 0)));
  const platFixed = safeNonNegative(config.platformFeeFixed, 0);
  const taxPct = Math.min(100, Math.max(0, safeNonNegative(config.taxPercent, 0)));
  const otherCosts = safeNonNegative(config.otherCostPerSale, 0);
  const desiredMarginPct = Math.min(
    99.9,
    Math.max(0, safeNonNegative(config.desiredMarginPercent, 0)),
  );

  let commissionDiscount = 0;
  let platformFee = 0;
  let taxes = 0;
  let netRevenueBeforeAds = 0;
  let avoidedDoubleDeduction = false;

  if (config.revenueIsAlreadyNet) {
    avoidedDoubleDeduction = platPct > 0 || platFixed > 0 || taxPct > 0;
    const afterPct = grossAvgTicket * (netPct / 100);
    commissionDiscount = round2(grossAvgTicket - afterPct);
    netRevenueBeforeAds = round2(afterPct - otherCosts);
  } else if (useObserved && observed?.observedNetAvgTicket !== null) {
    // Nas vendas observadas, `net_amount` já vem líquido da plataforma; não desconta taxa de plataforma duas vezes.
    avoidedDoubleDeduction = platPct > 0 || platFixed > 0;
    const baseNet = observed!.observedNetAvgTicket as number;
    taxes = round2(grossAvgTicket * (taxPct / 100));
    netRevenueBeforeAds = round2(baseNet - taxes - otherCosts);
  } else {
    commissionDiscount = round2(grossAvgTicket * (1 - netPct / 100));
    platformFee = round2(grossAvgTicket * (platPct / 100) + platFixed);
    taxes = round2(grossAvgTicket * (taxPct / 100));
    netRevenueBeforeAds = round2(
      grossAvgTicket - commissionDiscount - platformFee - taxes - otherCosts,
    );
  }

  const bp = config.baselineParams;
  const baseline = {
    cpvMax: round2(grossAvgTicket * (safeNonNegative(bp.cpvMaxPercent, 5) / 100)),
    cpiMax: round2(grossAvgTicket * (safeNonNegative(bp.cpiMaxPercent, 25) / 100)),
    cpaIdeal: round2(grossAvgTicket * (safeNonNegative(bp.cpaIdealPercent, 35) / 100)),
    cpaAcceptable: round2(grossAvgTicket * (safeNonNegative(bp.cpaAcceptablePercent, 50) / 100)),
    cpaAttention: round2(grossAvgTicket * (safeNonNegative(bp.cpaAttentionPercent, 65) / 100)),
    referenceAdsetBudget: round2(
      grossAvgTicket * (safeNonNegative(bp.adsetBudgetPercent, 45) / 100),
    ),
  };

  if (netRevenueBeforeAds <= 0) {
    warnings.push(
      "Custos e taxas superam ou igualam a receita média por venda. A oferta está inviável antes mesmo dos anúncios.",
    );
    return {
      ticketSourceUsed: useObserved ? "observed" : "manual",
      grossAvgTicket: round2(grossAvgTicket),
      deductionsBreakdown: {
        platformFee,
        taxes,
        otherCosts,
        commissionDiscount,
        avoidedDoubleDeduction,
      },
      netRevenueBeforeAds: round2(netRevenueBeforeAds),
      cpaBreakEven: null,
      cpaMaxForMargin: null,
      cpaIdealReference: null,
      cpaIdealSource: "unviable",
      roasBreakEven: null,
      roasForDesiredMargin: null,
      isViable: false,
      viabilityWarnings: warnings,
      baseline,
    };
  }

  const desiredProfitAmount = grossAvgTicket * (desiredMarginPct / 100);
  const rawCpaMaxForMargin = round2(netRevenueBeforeAds - desiredProfitAmount);
  const cpaMaxForMargin = rawCpaMaxForMargin > 0 ? rawCpaMaxForMargin : null;

  if (cpaMaxForMargin === null) {
    warnings.push(
      `A margem desejada de ${desiredMarginPct}% não deixa espaço para custo de anúncio (receita líquida insuficiente).`,
    );
  }

  const cpaBreakEven = round2(netRevenueBeforeAds);
  const roasBreakEven =
    grossAvgTicket > 0 ? round2(grossAvgTicket / cpaBreakEven) : null;
  const roasForDesiredMargin =
    grossAvgTicket > 0 && cpaMaxForMargin !== null
      ? round2(grossAvgTicket / cpaMaxForMargin)
      : null;

  let cpaIdealReference: number | null = null;
  let cpaIdealSource: OfferFinancialResult["cpaIdealSource"] = "unviable";

  if (cpaMaxForMargin !== null) {
    cpaIdealReference = round2(Math.min(baseline.cpaIdeal, cpaMaxForMargin));
    cpaIdealSource = "financial_viability";
    if (cpaMaxForMargin < baseline.cpaIdeal) {
      warnings.push(
        `O CPA ideal financeiro (${cpaMaxForMargin.toFixed(2)}) está abaixo da referência genérica (${baseline.cpaIdeal.toFixed(2)}). A viabilidade financeira tem prioridade.`,
      );
    }
  } else {
    cpaIdealReference = round2(Math.min(baseline.cpaIdeal, cpaBreakEven));
    cpaIdealSource = "generic_baseline";
  }

  return {
    ticketSourceUsed: useObserved ? "observed" : "manual",
    grossAvgTicket: round2(grossAvgTicket),
    deductionsBreakdown: {
      platformFee,
      taxes,
      otherCosts,
      commissionDiscount,
      avoidedDoubleDeduction,
    },
    netRevenueBeforeAds: round2(netRevenueBeforeAds),
    cpaBreakEven,
    cpaMaxForMargin,
    cpaIdealReference,
    cpaIdealSource,
    roasBreakEven,
    roasForDesiredMargin,
    isViable: cpaMaxForMargin !== null,
    viabilityWarnings: warnings,
    baseline,
  };
}

export function sanitizeOfferInput(raw: Record<string, unknown>): IntelligenceOfferConfig {
  const def = createDefaultOfferConfig();
  const bpRaw = (raw.baselineParams ?? raw.baseline_params ?? {}) as Record<string, unknown>;
  const thRaw = (raw.thresholds ?? {}) as Record<string, unknown>;
  const currencyRaw = String(raw.currency ?? def.currency).trim().toUpperCase();
  const currency = /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : "BRL";
  const gapRaw = String(thRaw.roasGapClassification ?? def.thresholds.roasGapClassification);
  const roasGapClassification: MetricClassification =
    gapRaw === "healthy" || gapRaw === "attention" || gapRaw === "critical" || gapRaw === "undefined"
      ? gapRaw
      : "undefined";

  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : undefined,
    dashboardId:
      typeof raw.dashboardId === "string" && raw.dashboardId.trim()
        ? raw.dashboardId.trim()
        : undefined,
    offerName: String(raw.offerName ?? raw.offer_name ?? def.offerName).trim().slice(0, 120) || def.offerName,
    linkedProductName:
      typeof (raw.linkedProductName ?? raw.linked_product_name) === "string" &&
      String(raw.linkedProductName ?? raw.linked_product_name).trim()
        ? String(raw.linkedProductName ?? raw.linked_product_name).trim().slice(0, 160)
        : null,
    salesPlatform:
      String(raw.salesPlatform ?? raw.sales_platform ?? def.salesPlatform).trim().toLowerCase().slice(0, 40) || "hotmart",
    adAccountId:
      typeof (raw.adAccountId ?? raw.ad_account_id) === "string" &&
      String(raw.adAccountId ?? raw.ad_account_id).trim()
        ? String(raw.adAccountId ?? raw.ad_account_id).trim()
        : null,
    currency,
    dataSource: (raw.dataSource ?? raw.data_source) === "observed" ? "observed" : "manual",
    mainPrice: round2(safeNonNegative(raw.mainPrice ?? raw.main_price, def.mainPrice)),
    estimatedAvgTicket: round2(
      safeNonNegative(raw.estimatedAvgTicket ?? raw.estimated_avg_ticket, def.estimatedAvgTicket),
    ),
    netPercent: round2(Math.min(100, safeNonNegative(raw.netPercent ?? raw.net_percent, def.netPercent))),
    revenueIsAlreadyNet: Boolean(raw.revenueIsAlreadyNet ?? raw.revenue_is_already_net ?? false),
    platformFeePercent: round2(
      Math.min(100, safeNonNegative(raw.platformFeePercent ?? raw.platform_fee_percent, def.platformFeePercent)),
    ),
    platformFeeFixed: round2(
      safeNonNegative(raw.platformFeeFixed ?? raw.platform_fee_fixed, def.platformFeeFixed),
    ),
    taxPercent: round2(Math.min(100, safeNonNegative(raw.taxPercent ?? raw.tax_percent, def.taxPercent))),
    otherCostPerSale: round2(
      safeNonNegative(raw.otherCostPerSale ?? raw.other_cost_per_sale, def.otherCostPerSale),
    ),
    desiredMarginPercent: round2(
      Math.min(99.9, safeNonNegative(raw.desiredMarginPercent ?? raw.desired_margin_percent, def.desiredMarginPercent)),
    ),
    testSpendLimit: round2(safeNonNegative(raw.testSpendLimit ?? raw.test_spend_limit, def.testSpendLimit)),
    minDataSpend: round2(safeNonNegative(raw.minDataSpend ?? raw.min_data_spend, def.minDataSpend)),
    minDataClicks: Math.round(safeNonNegative(raw.minDataClicks ?? raw.min_data_clicks, def.minDataClicks)),
    minDataPurchases: Math.round(
      safeNonNegative(raw.minDataPurchases ?? raw.min_data_purchases, def.minDataPurchases),
    ),
    baselineParams: {
      cpvMaxPercent: round2(safeNonNegative(bpRaw.cpvMaxPercent, DEFAULT_BASELINE_PARAMS.cpvMaxPercent)),
      cpiMaxPercent: round2(safeNonNegative(bpRaw.cpiMaxPercent, DEFAULT_BASELINE_PARAMS.cpiMaxPercent)),
      cpaIdealPercent: round2(safeNonNegative(bpRaw.cpaIdealPercent, DEFAULT_BASELINE_PARAMS.cpaIdealPercent)),
      cpaAcceptablePercent: round2(
        safeNonNegative(bpRaw.cpaAcceptablePercent, DEFAULT_BASELINE_PARAMS.cpaAcceptablePercent),
      ),
      cpaAttentionPercent: round2(
        safeNonNegative(bpRaw.cpaAttentionPercent, DEFAULT_BASELINE_PARAMS.cpaAttentionPercent),
      ),
      adsetBudgetPercent: round2(
        safeNonNegative(bpRaw.adsetBudgetPercent, DEFAULT_BASELINE_PARAMS.adsetBudgetPercent),
      ),
    },
    thresholds: {
      cpmHealthyMax: round2(safeNonNegative(thRaw.cpmHealthyMax, DEFAULT_METRIC_THRESHOLDS.cpmHealthyMax)),
      cpmAttentionMax: round2(safeNonNegative(thRaw.cpmAttentionMax, DEFAULT_METRIC_THRESHOLDS.cpmAttentionMax)),
      cpvHealthyMaxPercent: round2(
        safeNonNegative(thRaw.cpvHealthyMaxPercent, DEFAULT_METRIC_THRESHOLDS.cpvHealthyMaxPercent),
      ),
      cpvAttentionMaxPercent: round2(
        safeNonNegative(thRaw.cpvAttentionMaxPercent, DEFAULT_METRIC_THRESHOLDS.cpvAttentionMaxPercent),
      ),
      connectRateHealthyMin: round2(
        safeNonNegative(thRaw.connectRateHealthyMin, DEFAULT_METRIC_THRESHOLDS.connectRateHealthyMin),
      ),
      connectRateAttentionMin: round2(
        safeNonNegative(thRaw.connectRateAttentionMin, DEFAULT_METRIC_THRESHOLDS.connectRateAttentionMin),
      ),
      pageToCheckoutHealthyMin: round2(
        safeNonNegative(thRaw.pageToCheckoutHealthyMin, DEFAULT_METRIC_THRESHOLDS.pageToCheckoutHealthyMin),
      ),
      pageToCheckoutAttentionMin: round2(
        safeNonNegative(thRaw.pageToCheckoutAttentionMin, DEFAULT_METRIC_THRESHOLDS.pageToCheckoutAttentionMin),
      ),
      pageToPurchaseHealthyMin: round2(
        safeNonNegative(thRaw.pageToPurchaseHealthyMin, DEFAULT_METRIC_THRESHOLDS.pageToPurchaseHealthyMin),
      ),
      pageToPurchaseAttentionMin: round2(
        safeNonNegative(thRaw.pageToPurchaseAttentionMin, DEFAULT_METRIC_THRESHOLDS.pageToPurchaseAttentionMin),
      ),
      checkoutConvHealthyMin: round2(
        safeNonNegative(thRaw.checkoutConvHealthyMin, DEFAULT_METRIC_THRESHOLDS.checkoutConvHealthyMin),
      ),
      checkoutConvAttentionMin: round2(
        safeNonNegative(thRaw.checkoutConvAttentionMin, DEFAULT_METRIC_THRESHOLDS.checkoutConvAttentionMin),
      ),
      orderBumpConvHealthyMin: round2(
        safeNonNegative(thRaw.orderBumpConvHealthyMin, DEFAULT_METRIC_THRESHOLDS.orderBumpConvHealthyMin),
      ),
      orderBumpConvAttentionMin: round2(
        safeNonNegative(thRaw.orderBumpConvAttentionMin, DEFAULT_METRIC_THRESHOLDS.orderBumpConvAttentionMin),
      ),
      roasHealthyMin: round2(safeNonNegative(thRaw.roasHealthyMin, DEFAULT_METRIC_THRESHOLDS.roasHealthyMin)),
      roasAttentionMin: round2(safeNonNegative(thRaw.roasAttentionMin, DEFAULT_METRIC_THRESHOLDS.roasAttentionMin)),
      roasCriticalMax: round2(safeNonNegative(thRaw.roasCriticalMax, DEFAULT_METRIC_THRESHOLDS.roasCriticalMax)),
      roasGapClassification,
    },
  };
}

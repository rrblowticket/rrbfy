import type { DiagnosticTestRound, DiagnosticV2Report } from "./v2";

export type { DiagnosticTestRound, DiagnosticV2Report };

export const ENGINE_VERSION = "2.0.0" as const;

export type DataAvailabilityState =
  | "ok"
  | "real_zero"
  | "missing"
  | "na"
  | "delay"
  | "integration_error"
  | "insufficient_sample";

export type MetricValue<T = number | null> = {
  value: T;
  state: DataAvailabilityState;
  note?: string;
};

export type PeriodPreset =
  | "today"
  | "yesterday"
  | "last_3_delivery_days"
  | "last_7_delivery_days"
  | "last_30d"
  | "since_test_start"
  | "last_active_period"
  | "custom";

export type DiagnosticoMainTab = "diagnostico" | "historico" | "avancado";

export type AdStatusFilter = "active" | "all_non_archived" | "with_archived" | "paused";

export type AttributionViewMode =
  | "exact_utm"
  | "fallback_commercial"
  | "meta_pixel";

export type DiagnosticExperienceMode = "simples" | "avancado";

export type EntityLevel = "account" | "campaign" | "adset" | "ad";

export type CreativeFormat = "video" | "image" | "carousel" | "unknown";

export type RuleCode = "A" | "B" | "C" | "D" | "E" | "F";

export type StageStatus =
  | "healthy"
  | "warning"
  | "critical"
  | "no_data"
  | "na"
  | "insufficient";

export type DiagnosticBenchmarks = {
  lowTicket?: import("./low-ticket").LowTicketSettings;
  cpmWarnHigh: number;
  cpmBadHigh: number;
  ctrLinkWarnLow: number;
  ctrLinkBadLow: number;
  ctrOutboundWarnLow: number;
  connectRateWarnLow: number;
  connectRateBadLow: number;
  hookRateWarnLow: number;
  holdRateWarnLow: number;
  pageToIcWarnLow: number;
  icToPurchaseWarnLow: number;
  roasGood: number;
  frequencyFatigueHigh: number;
  ctrFatigueMinPct: number;
  cpcLinkWarnHigh?: number;
  costPerVisitWarnHigh?: number;
  hookRateBadLow?: number;
  pageToIcBadLow?: number;
  icToPurchaseBadLow?: number;
};

export type DiagnosticSufficiency = {
  minImpressionsForRate: number;
  minClicksForConnect: number;
  minLpvForCheckout: number;
  minCheckoutsForSales: number;
  minSpendFactorOfCpa: number;
  minDeliveryDays: number;
  minVisitsForPreliminaryCost?: number;
  minOrdersForWinner?: number;
  minSaleDaysForWinner?: number;
};

export type ProductFinancialProfileInput = {
  id?: string;
  dashboardId?: string | null;
  productKey: string;
  productName: string;
  externalProductId?: string | null;
  offerCodes: string[];
  planPrices: number[];
  netRevenuePerOrder: number | null;
  targetMarginPct: number;
  additionalVariableCost: number;
  mediaCostMultiplier: number;
  cpaTarget: number | null;
  adTestLimit: number | null;
  campaignTestLimit: number | null;
  limitIsMediaOnly: boolean;
  attributionWindowDays: number;
  lossTolerance: number;
  commercialCoverageStart?: string | null;
  isReferenceActivated: boolean;
  referenceNotes?: string | null;
  benchmarks: DiagnosticBenchmarks;
  sufficiency: DiagnosticSufficiency;
};

export type ProductFinancialEconomics = {
  productKey: string;
  productName: string;
  /** B: Ticket bruto ou base de receita por venda (R$) */
  ticketBaseB: number | null;
  /** L: Receita líquida unitária pós-taxas do checkout (R$) */
  netUnitRevenueL: number | null;
  /** C: Custo variável adicional por pedido (R$) */
  additionalVariableCostC: number;
  /** F: Fator multiplicador de mídia (imposto/IOF/taxa de cartão na mídia, >= 1) */
  mediaCostMultiplierF: number;
  /** m: Margem desejada como fração (0..1) */
  targetMarginFractionM: number;
  targetMarginPct: number;
  isPartialCostMode: boolean;
  isUnviable: boolean;
  unviableReason: string | null;
  cpaBreakEven: number | null;
  cpaTarget: number | null;
  cpaTargetSource: "formula" | "custom_override" | "unavailable";
  roasBreakEven: number | null;
  roasTarget: number | null;
  adTestLimitEffective: number | null;
  adTestLimitIsSuggested: boolean;
  campaignTestLimitEffective: number | null;
  campaignTestLimitIsSuggested: boolean;
  limitIsMediaOnly: boolean;
  /** Realizados sobre o período analisado */
  totalMediaSpend: number;
  totalEffectiveMediaCost: number;
  totalNetRevenue: number;
  totalVariableCosts: number;
  contributionResult: number | null;
  realizedMarginPct: number | null;
  realizedRoi: number | null;
  marginStatus: "above_target" | "between_target_and_breakeven" | "below_breakeven" | "no_revenue" | "unviable";
};

export type DiagnosticRawMetaRow = {
  organizationId?: string | null;
  adAccountId: string;
  adAccountName?: string | null;
  currency?: string | null;
  date: string;
  campaignId: string;
  campaignName: string;
  adsetId: string | null;
  adsetName: string | null;
  adId: string | null;
  adName: string | null;
  status?: string | null;
  effectiveStatus?: string | null;
  pausedAt?: string | null;
  budget?: number | null;
  budgetType?: string | null;
  creativeFormat?: string | null;
  thumbnailUrl?: string | null;
  videoDurationSec?: number | null;
  spend: number;
  impressions: number;
  reach: number;
  totalClicks?: number | null;
  linkClicks: number;
  outboundClicks?: number | null;
  landingPageViews: number;
  lpvMeasured?: boolean;
  icValueAvailable?: boolean;
  addToCart: number;
  initiateCheckout: number | null;
  icMeasured?: boolean | null;
  metaPurchases?: number | null;
  metaPurchaseValue?: number | null;
  videoPlays?: number | null;
  video3sViews?: number | null;
  thruplays?: number | null;
  videoAvgTimeSec?: number | null;
  videoP25?: number | null;
  videoP50?: number | null;
  videoP75?: number | null;
  videoP95?: number | null;
  videoP100?: number | null;
};

export type DiagnosticRawOrder = {
  id: string;
  platform: string;
  externalOrderId: string;
  productName: string;
  externalProductId?: string | null;
  offerCode?: string | null;
  status: string;
  paymentMethod?: string | null;
  grossAmount: number;
  netAmount: number;
  refundedAmount?: number | null;
  itemRole?: "main" | "bump" | "upsell" | "unknown";
  utmSource?: string | null;
  utmCampaign?: string | null;
  utmMedium?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  sck?: string | null;
  xcod?: string | null;
  createdAt: string;
  approvedAt?: string | null;
  chargebackAt?: string | null;
};

export type DiagnosticTelemetryRow = {
  sessionKey: string;
  pageUrl?: string | null;
  pageVersion?: string | null;
  utmCampaign?: string | null;
  utmMedium?: string | null;
  utmContent?: string | null;
  utmTerm?: string | null;
  stage: string;
  planSlot?: string | null;
  occurredAt: string;
};

export type DiagnosticExperimentRow = {
  id: string;
  dashboardId?: string | null;
  campaignId?: string | null;
  adsetId?: string | null;
  adId?: string | null;
  hypothesis: string;
  creativeName?: string | null;
  hookDescription?: string | null;
  personaTarget?: string | null;
  attractedAudienceNote?: string | null;
  pageVersion?: string | null;
  startedAt: string;
  maxInvestment?: number | null;
  budgetMode?: string | null;
  changeMade?: string | null;
  outcomeStatus: "running" | "promising" | "winner" | "paused" | "inconclusive";
  resultNotes?: string | null;
  createdAt: string;
};

export type HotmartChannelHealthSummary = {
  api: {
    status: "connected" | "auth_error" | "not_configured" | "network_error";
    message: string;
    lastAttemptAt?: string | null;
    lastSuccessAt?: string | null;
    httpStatus?: number | null;
  };
  webhook: {
    configured: boolean;
    status: "healthy" | "warning" | "missing" | "no_events_yet";
    message: string;
    lastEventAt?: string | null;
    lastFailedAt?: string | null;
    lastErrorMessage?: string | null;
  };
  coverage?: {
    dashboardScopedOrders: number;
    earliestOrderAt: string | null;
    latestOrderAt: string | null;
  };
};

export type ReconciledOrder = DiagnosticRawOrder & {
  dedupKey: string;
  checkoutRootKey: string;
  parsedCampaignName: string | null;
  parsedCampaignId: string | null;
  parsedAdsetName: string | null;
  parsedAdsetId: string | null;
  parsedAdName: string | null;
  parsedAdId: string | null;
  parsedSource: string | null;
  parsedTerm: string | null;
  netRealized: number;
  isCountedApproved: boolean;
  isPendingPayment: boolean;
  isRefundedOrChargeback: boolean;
  hasAnyUtmOrTracking: boolean;
};

export type ConsolidatedCheckout = {
  checkoutRootKey: string;
  platform: string;
  date: string;
  createdAt: string;
  status: "approved" | "pending" | "refunded" | "chargeback" | "other";
  paymentMethod: string | null;
  grossTotal: number;
  netTotal: number;
  itemsCount: number;
  hasBumpOrUpsell: boolean;
  bumpItemsCount: number;
  mainProductName: string;
  parsedCampaignName: string | null;
  parsedCampaignId: string | null;
  parsedAdsetName: string | null;
  parsedAdsetId: string | null;
  parsedAdName: string | null;
  parsedAdId: string | null;
  hasAnyUtmOrTracking: boolean;
  matchedAccountId?: string | null;
  matchedAdCompositeKey?: string | null;
  matchedCampaignId: string | null;
  matchedAdsetId: string | null;
  matchedAdId: string | null;
  attributionState: "matched_entity" | "utm_unmatched" | "unattributed";
};

export type AggregatedMetrics = {
  spend: number;
  impressions: number;
  reachSumDaily: number;
  reachDeduplicated: number | null;
  reachIsApproxSum: boolean;
  frequency: number | null;
  cpm: number | null;
  clicksTotal: number | null;
  ctrTotal: number | null;
  cpcTotal: number | null;
  linkClicks: number;
  ctrLink: number | null;
  cpcLink: number | null;
  outboundClicks: number | null;
  ctrOutbound: number | null;
  cpcOutbound: number | null;
  outboundAvailability: DataAvailabilityState;
  clickSpreadRatio: number | null;
  lpv: number;
  connectRate: number | null;
  connectRateUsesLinkFallback: boolean;
  costPerLpv: number | null;
  atc: number;
  ic: number;
  costPerIc: number | null;
  icFromLpvRate: number | null;
  icFromLinkRate: number | null;
  creativeFormat: CreativeFormat;
  videoPlays: number | null;
  video3sViews: number | null;
  thruplays: number | null;
  videoAvgTimeSec: number | null;
  videoP25: number | null;
  videoP50: number | null;
  videoP75: number | null;
  videoP95: number | null;
  videoP100: number | null;
  hookRate: number | null;
  holdRate: number | null;
  videoCompletionRate: number | null;
  isShortVideoUnder15s: boolean;

  // View A: Atribuição Exata (UTM / sck / xcod reconciliados com a entidade)
  exactCheckoutsApproved: number;
  exactItemsSold: number;
  exactBumpCheckouts: number;
  exactBumpRate: number | null;
  exactGrossRevenue: number;
  exactNetRevenue: number;
  exactAov: number | null;
  exactCpa: number | null;
  exactRoas: number | null;
  exactLpvToPurchaseRate: number | null;
  exactIcToPurchaseRate: number | null;
  exactEpc: number | null;
  exactRevenuePerLpv: number | null;
  exactWilsonLpvToPurchase: [number, number] | null;
  exactWilsonIcToPurchase: [number, number] | null;
  exactPendingPixCount: number;
  exactPendingPixValue: number;
  exactRefundsCount: number;
  exactRefundsAmount: number;
  exactChargebacksCount: number;

  // View B: Fallback Comercial Total (inclui pedidos sem UTM no mesmo dashboard/período)
  unattributedCheckoutsApproved: number;
  unattributedNetRevenue: number;
  commercialCheckoutsApproved: number;
  commercialNetRevenue: number;
  commercialCpa: number | null;
  commercialRoas: number | null;
  commercialPendingPixCount: number;
  commercialPendingPixValue: number;

  // View C: Pixel / Conversões da Meta
  metaPurchases: number | null;
  metaPurchaseValue: number | null;
  metaCpa: number | null;
  metaRoas: number | null;
  divergenceMetaVsExactPct: number | null;
};

export type DiagnosticStageResult = {
  id:
    | "distribuicao_leilao"
    | "retencao_gancho"
    | "atracao_clique"
    | "carregamento_pagina"
    | "oferta_promessa"
    | "tabela_planos_cta"
    | "intencao_checkout"
    | "conversao_checkout"
    | "order_bump_aov"
    | "atribuicao_utm"
    | "unidade_economica";
  order: number;
  name: string;
  shortName: string;
  status: StageStatus;
  headline: string;
  primaryMetricLabel: string;
  primaryMetricValue: string;
  benchmarkText: string;
  availability: DataAvailabilityState;
  explanation: string;
  evidence: string[];
  requiresTelemetry?: boolean;
};

export type DiagnosticFinding = {
  id: string;
  ruleCode: RuleCode;
  severity: "priority" | "high" | "medium" | "info";
  title: string;
  summary: string;
  whyItHappened: string[];
  actionPlan: string[];
  metricsSnapshot: string[];
  scopeLevel: EntityLevel;
  scopeId: string;
  scopeName: string;
};

export type DiagnosticEntityNode = {
  level: "campaign" | "adset" | "ad";
  id: string;
  name: string;
  campaignId: string;
  campaignName: string;
  adsetId: string | null;
  adsetName: string | null;
  adId: string | null;
  adName: string | null;
  effectiveStatus: string;
  pausedAt: string | null;
  budget: number;
  budgetType: string | null;
  creativeFormat: CreativeFormat;
  thumbnailUrl: string | null;
  videoDurationSec: number | null;
  deliveryDaysCount: number;
  lastDeliveryDate: string | null;
  metrics: AggregatedMetrics;
  economics: ProductFinancialEconomics;
  ruleTriggered: RuleCode;
  recommendPause: boolean;
  pauseReason: string | null;
  priorityFinding: DiagnosticFinding | null;
  sampleSufficientForDecision: boolean;
  sampleWarning: string | null;
  children: DiagnosticEntityNode[];
};

export type DailyTrendPoint = {
  date: string;
  spend: number;
  impressions: number;
  reach: number;
  linkClicks: number;
  outboundClicks: number | null;
  lpv: number;
  ic: number;
  exactApprovedCheckouts: number;
  commercialApprovedCheckouts: number;
  pendingPixCount: number;
  exactNetRevenue: number;
  commercialNetRevenue: number;
  cpaExact: number | null;
  roasExact: number | null;
  connectRate: number | null;
  ctrLink: number | null;
  isDeliveryGap: boolean;
};

export type PersonaHookHypothesis = {
  id: string;
  title: string;
  category: "gancho" | "persona" | "formato" | "pagina" | "oferta" | "tracking";
  observation: string;
  hypothesis: string;
  suggestedTest: string;
  confidence: "alta" | "media" | "exploratoria";
};

export type FunnelStepMetric = {
  id: string;
  label: string;
  count: number | null;
  conversionFromPrev: number | null;
  cumulativeConversion: number | null;
  costPerEvent: number | null;
  wilson95: [number, number] | null;
  availability: DataAvailabilityState;
  note?: string;
};

export type DiagnosticEvaluationInput = {
  since: string;
  until: string;
  preset: PeriodPreset;
  dashboardId: string | null;
  dashboardName: string;
  attributionView: AttributionViewMode;
  profile: ProductFinancialProfileInput;
  metaRows: DiagnosticRawMetaRow[];
  orders: DiagnosticRawOrder[];
  telemetryEvents?: DiagnosticTelemetryRow[];
  experiments?: DiagnosticExperimentRow[];
  hotmartHealth: HotmartChannelHealthSummary;
  accountDeduplicatedReach?: number | null;
  metaLastSyncAt?: string | null;
  activeAdAccountsCount: number;
  organizationId?: string | null;
  icTrackingConfigured?: boolean;
  commercialIntegrationHealthy?: boolean;
  testRounds?: DiagnosticTestRound[];
  selectedRoundId?: string | null;
  roundHistoryMetaRows?: DiagnosticRawMetaRow[];
  accountEarliestMetaDate?: string | null;
  previousPeriodMetaRows?: DiagnosticRawMetaRow[];
  previousPeriodOrders?: DiagnosticRawOrder[];
  decisionPreviousPeriodMetaRows?: DiagnosticRawMetaRow[];
  decisionPreviousPeriodOrders?: DiagnosticRawOrder[];
  decisionPreviousPeriodRange?: { since: string; until: string } | null;
  statusFilter?: AdStatusFilter;
  selectedCampaignId?: string | null;
  selectedAdsetId?: string | null;
  selectedAdKeys?: string[];
  isPartialDay?: boolean;
  decisionBudget?: import("./decision/budget-suggestion").DecisionBudgetInput | null;
  lastBudgetChangeAt?: string | null;
  cooldownHistoryConfirmed?: boolean;
  timezone?: string;
  nowIso?: string | null;
};

export type DiagnosticReport = {
  engineVersion: typeof ENGINE_VERSION;
  generatedAt: string;
  since: string;
  until: string;
  preset: PeriodPreset;
  deliveryDaysCount: number;
  calendarDaysCount: number;
  dashboardId: string | null;
  dashboardName: string;
  attributionView: AttributionViewMode;
  profile: ProductFinancialProfileInput;
  economics: ProductFinancialEconomics;
  summary: AggregatedMetrics;
  funnel: FunnelStepMetric[];
  dailySeries: DailyTrendPoint[];
  stages: DiagnosticStageResult[];
  priorityFinding: DiagnosticFinding;
  secondaryActions: DiagnosticFinding[];
  allFindings: DiagnosticFinding[];
  hierarchy: DiagnosticEntityNode[];
  unattributedCheckouts: ConsolidatedCheckout[];
  telemetrySummary: {
    hasTelemetryData: boolean;
    totalSessions: number;
    stagesCount: Record<string, number>;
    planClicks: Record<string, number>;
  };
  hypotheses: PersonaHookHypothesis[];
  hotmartHealth: HotmartChannelHealthSummary;
  dataQuality: {
    hasAnyMetaDelivery: boolean;
    hasAnyOrders: boolean;
    metaLastSyncAt: string | null;
    outboundClicksAvailable: boolean;
    deduplicatedReachAvailable: boolean;
    commercialCoverageStart: string | null;
    historicalGapWarning: string | null;
    attributionGapPct: number | null;
    overallTrustLabel: "confiavel" | "parcial" | "amostra_insuficiente" | "acao_necessaria_integracao";
    trustReasons: string[];
  };
  v2: DiagnosticV2Report;
  intelligence?: import("./intelligence").CampaignIntelligence | null;
  decision?: import("./decision/decision-engine").DecisionResult | null;
};


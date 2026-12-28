import { campaignIdFromProfile, resolveIntelligenceSettings } from "./low-ticket";
import {
  buildAdCompositeKey,
  consolidateAndMatchCheckouts,
  fromCents,
  reconcileOrders,
  resolveOutboundAvailability,
  roundHalfUp,
  safeRatio,
  toCents,
} from "./math";
import { computeProductEconomics } from "./profiles";
import { classifyOperationalStatus } from "@/lib/meta/ad-status";
import type {
  AdStatusFilter,
  AttributionViewMode,
  ConsolidatedCheckout,
  CreativeFormat,
  DiagnosticEvaluationInput,
  DiagnosticRawMetaRow,
  ProductFinancialEconomics,
  ProductFinancialProfileInput,
} from "./types";

export const ENGINE_V2_VERSION = "2.0.0" as const;

export type DiagnosticTestRound = {
  id: string;
  dashboardId: string | null;
  name: string;
  productKey: string;
  productName: string | null;
  accountId: string | null;
  campaignId: string | null;
  participantAdKeys: string[];
  startedAt: string;
  endedAt: string | null;
  status: "running" | "completed" | "paused" | "inconclusive";
  cpaTarget: number | null;
  adSpendLimit: number | null;
  totalSpendLimit: number | null;
  plannedDailyBudgetPerAd: number | null;
  plannedDays: number | null;
  hypothesis: string | null;
  notes: string | null;
  createdAt?: string;
};

export type V2TriageReferences = {
  hookRateLow: number;
  holdRate15sLow: number;
  ctrLinkLow: number;
  cpcLinkHigh: number;
  cpmHigh: number;
  connectRateLow: number;
  costPerVisitHigh: number;
  pageToIcLow: number;
  icToPurchaseLow: number;
  minImpressionsForClick: number;
  minClicksForArrival: number;
  minVisitsForPage: number;
  minVisitsForPreliminaryCost: number;
  minCheckoutsForClosing: number;
  minOrdersForWinner: number;
  minSaleDaysForWinner: number;
};

export type MetricExplainability = {
  key: string;
  label: string;
  formattedValue: string;
  simpleDefinition: string;
  filledFormula: string;
  referenceText: string;
  editableFieldLabel?: string;
  limitation: string;
  suggestedAction: string;
};

export type PriorityDomain =
  | "dados"
  | "criativo"
  | "trafego"
  | "pagina"
  | "checkout"
  | "financeiro";

export type CreativeDetailItem = {
  key: string;
  label: string;
  value: string;
  note?: string;
  explain: MetricExplainability;
};

export type CreativeDetailAccordionSection = {
  id: "criativo" | "trafego" | "pagina" | "checkout" | "financeiro";
  order: 1 | 2 | 3 | 4 | 5;
  title: string;
  question: string;
  status: "ok" | "attention" | "critical" | "preliminary" | "na" | "missing";
  statusLabel: string;
  defaultExpanded: boolean;
  summaryText: string;
  items: CreativeDetailItem[];
};

export type CreativeRoundProgress = {
  roundId: string;
  roundName: string;
  periodSpend: number;
  cumulativeSpend: number;
  adLimit: number | null;
  remainingBalance: number | null;
  exceededAmount: number;
  pctUsed: number | null;
  isPartialHistory: boolean;
};

export type CreativeDecisionV2 = {
  engineVersion: typeof ENGINE_V2_VERSION;
  ruleId: string;
  situation: string;
  situationTone: "positive" | "warning" | "negative" | "neutral" | "lilac";
  preliminaryNote: string | null;
  priorityDomain: PriorityDomain;
  confidence: "baixa" | "media" | "alta";
  confidenceReason: string;
  recommendPause: boolean;
  headline: string;
  explanation: string;
  nextAction: string;
  whereToChange: string;
  whatToPreserve: string;
  reevaluationCondition: string;
  missingEvidence: string[];
  observedValues: string[];
  requiredConversionPct: number | null;
  requiredConversionExplanation: string | null;
};

export type CreativeDiagnosticRow = {
  compositeKey: string;
  organizationId: string;
  adAccountId: string;
  adAccountName: string;
  campaignId: string;
  campaignName: string;
  adsetId: string | null;
  adsetName: string | null;
  adId: string;
  adName: string;
  effectiveStatus: string;
  isPaused: boolean;
  isArchived: boolean;
  pausedAt: string | null;
  creativeFormat: CreativeFormat;
  thumbnailUrl: string | null;
  videoDurationSec: number | null;
  deliveryDaysCount: number;
  lastDeliveryDate: string | null;
  platformBudget: number | null;
  platformBudgetLevel: "campanha (CBO)" | "conjunto (ABO)" | "não informado";
  budgetCheckWarning: string | null;
  roundProgress: CreativeRoundProgress | null;
  spendCents: number;
  spend: number;
  impressions: number;
  linkClicks: number;
  outboundClicks: number | null;
  visits: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  costPerVisit: number | null;
  connectRate: number | null;
  connectRateIsApprox: boolean;
  icMeasured: boolean;
  checkouts: number | null;
  pageToIcRate: number | null;
  costPerIc: number | null;
  hookRate: number | null;
  holdRate15s: number | null;
  shortVideoCompletionRate: number | null;
  isShortVideo: boolean;
  reportedPurchases: number | null;
  reportedPurchasesSourceLabel: string;
  linkedMainOrders: number;
  linkedItemsSold: number;
  linkedPendingPixCount: number;
  linkedPendingPixValue: number;
  linkedRefundsCount: number;
  checkoutConversionRate: number | null;
  grossRevenue: number;
  netRevenue: number | null;
  observedCpa: number | null;
  grossRoas: number | null;
  netRoas: number | null;
  ticketNet: number | null;
  contributionResult: number | null;
  isPartialCost: boolean;
  decision: CreativeDecisionV2;
  detailSections: CreativeDetailAccordionSection[];
  headerExplains: Record<"cpm" | "ctr" | "cpc" | "costPerVisit", MetricExplainability>;
};

export type CreativeTableTotals = {
  adsCount: number;
  spendCents: number;
  spend: number;
  impressions: number;
  linkClicks: number;
  visits: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  costPerVisit: number | null;
  checkouts: number | null;
  reportedPurchases: number | null;
  reportedPurchasesSourceLabel: string;
};

export type DiagnosticFiveKpis = {
  mediaSpend: number;
  attributedSales: number | null;
  attributedSalesSourceLabel: string;
  unattributedSalesCount: number;
  unattributedSalesNet: number;
  cpa: number | null;
  cpaTarget: number | null;
  attributedNetRevenue: number | null;
  resultAfterCosts: number | null;
  isPartialCost: boolean;
  unattributedCaveat: string | null;
  scopeDescriptionPtBr: string;
};

export type UtmCoverageSummary = {
  eligibleMainOrdersTotal: number;
  eligibleExactMatchedOrders: number;
  coveragePct: number | null;
  labelPtBr: string;
  integrationCoveragePtBr: string;
};

export type VerdictRecommendationV2 = {
  id: string;
  priority: 1 | 2 | 3;
  title: string;
  observed: string;
  reference: string;
  hypothesis: string;
  whereToChange: string;
  whatToPreserve: string;
  reevaluationCondition: string;
  targetAdCompositeKey?: string;
  opensLimitsModal?: boolean;
};

export type DiagnosticVerdictV2 = {
  title: string;
  sentences: [string, string];
  confidence: "baixa" | "media" | "alta";
  confidenceReason: string;
  primaryActionLabel: string;
  primaryActionTarget: {
    type: "open_ad" | "open_limits" | "open_hotmart" | "include_paused" | "open_rounds";
    adCompositeKey?: string;
  };
  whyDetails: string[];
  recommendations: VerdictRecommendationV2[];
  requiredConversionPct: number | null;
  requiredConversionText: string | null;
};

export type RoundLedgerParticipant = {
  compositeKey: string;
  adId: string;
  adName: string;
  isPaused: boolean;
  isArchived: boolean;
  periodSpend: number;
  cumulativeSpend: number;
  adLimit: number | null;
  remainingBalance: number | null;
  exceededAmount: number;
  isPartialHistory: boolean;
};

export type ActiveRoundLedger = {
  round: DiagnosticTestRound;
  periodSpend: number;
  cumulativeSpend: number;
  totalLimit: number | null;
  totalRemainingBalance: number | null;
  totalExceededAmount: number;
  isPartialHistory: boolean;
  hiddenPausedParticipantsCount: number;
  hiddenPausedNotice: string | null;
  participants: RoundLedgerParticipant[];
};

export type PeriodComparisonSummary = {
  daysCount: number;
  currentLabel: string;
  previousLabel: string;
  currentSpend: number;
  previousSpend: number;
  spendDeltaPct: number | null;
  currentVisits: number;
  previousVisits: number;
  currentPurchases: number | null;
  previousPurchases: number | null;
  currentNetRevenue: number | null;
  previousNetRevenue: number | null;
  coverageCompatible: boolean;
  coverageWarning: string | null;
};

export type DiagnosticV2Report = {
  engineVersion: typeof ENGINE_V2_VERSION;
  references: V2TriageReferences;
  activeRoundId: string | null;
  activeRoundLedger: ActiveRoundLedger | null;
  allCandidateAds: Array<{
    compositeKey: string;
    adId: string;
    adName: string;
    adAccountId: string;
    adAccountName: string;
    campaignId: string;
    campaignName: string;
    effectiveStatus: string;
  }>;
  emptyActiveState: {
    isEmptyActive: boolean;
    pausedAdsAvailableCount: number;
    archivedAdsAvailableCount: number;
    hasHistoricalDelivery: boolean;
  };
  campaignOnlyRowsCount: number;
  fiveKpis: DiagnosticFiveKpis;
  utmCoverage: UtmCoverageSummary;
  verdict: DiagnosticVerdictV2;
  creatives: CreativeDiagnosticRow[];
  totals: CreativeTableTotals;
  periodComparison: PeriodComparisonSummary | null;
  materialGroupsCount: number;
};

function fmtBrl(v: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(v);
}

function fmtPct(v: number, decimals = 2): string {
  return `${v.toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function resolveV2References(
  profile: ProductFinancialProfileInput,
): V2TriageReferences {
  const b = profile.benchmarks;
  const s = profile.sufficiency;
  const settings = resolveIntelligenceSettings(profile);
  if (settings) {
    const { bands, minimums } = settings;
    return {
      hookRateLow:bands.hook.critical??bands.hook.healthy,holdRate15sLow:bands.hold.healthy,
      ctrLinkLow:bands.ctr.healthy,cpcLinkHigh:bands.cpc.healthy,cpmHigh:bands.cpm.critical??bands.cpm.healthy,
      connectRateLow:bands.connect.critical??bands.connect.healthy,costPerVisitHigh:b.costPerVisitWarnHigh??1.5,
      pageToIcLow:bands.pageCheckout.critical??bands.pageCheckout.healthy,icToPurchaseLow:bands.checkoutPurchase.critical??bands.checkoutPurchase.healthy,
      minImpressionsForClick:minimums.impressions,minClicksForArrival:minimums.clicks,minVisitsForPage:minimums.visits,
      minVisitsForPreliminaryCost:s.minVisitsForPreliminaryCost??3,minCheckoutsForClosing:minimums.checkouts,
      minOrdersForWinner:minimums.purchases,minSaleDaysForWinner:minimums.days,
    };
  }
  return {
    hookRateLow: b.hookRateBadLow ?? (b.hookRateWarnLow !== 25 ? b.hookRateWarnLow : 20),
    holdRate15sLow: b.holdRateWarnLow !== 15 ? b.holdRateWarnLow : 15,
    ctrLinkLow: b.ctrLinkWarnLow !== 1.2 ? b.ctrLinkWarnLow : 1,
    cpcLinkHigh: b.cpcLinkWarnHigh ?? 1.2,
    cpmHigh: b.cpmBadHigh !== 55 ? b.cpmBadHigh : b.cpmWarnHigh !== 35 ? b.cpmWarnHigh : 45,
    connectRateLow: b.connectRateWarnLow !== 70 ? b.connectRateWarnLow : 60,
    costPerVisitHigh: b.costPerVisitWarnHigh ?? 1.5,
    pageToIcLow: b.pageToIcBadLow ?? (b.pageToIcWarnLow !== 8 ? b.pageToIcWarnLow : 5),
    icToPurchaseLow: b.icToPurchaseBadLow ?? (b.icToPurchaseWarnLow !== 25 ? b.icToPurchaseWarnLow : 10),
    minImpressionsForClick: s.minImpressionsForRate !== 1000 ? s.minImpressionsForRate : 500,
    minClicksForArrival: s.minClicksForConnect !== 100 ? s.minClicksForConnect : 30,
    minVisitsForPage: s.minLpvForCheckout !== 100 ? s.minLpvForCheckout : 50,
    minVisitsForPreliminaryCost: s.minVisitsForPreliminaryCost ?? 3,
    minCheckoutsForClosing: s.minCheckoutsForSales !== 20 ? s.minCheckoutsForSales : 20,
    minOrdersForWinner: s.minOrdersForWinner ?? 10,
    minSaleDaysForWinner: s.minSaleDaysForWinner ?? 3,
  };
}

function resolveFormat(rows: DiagnosticRawMetaRow[]): CreativeFormat {
  let hasVideo = false;
  let hasCarousel = false;
  let hasImage = false;
  for (const r of rows) {
    const cf = (r.creativeFormat ?? "").toLowerCase();
    if (cf === "video") hasVideo = true;
    else if (cf === "carousel") hasCarousel = true;
    else if (cf === "image") hasImage = true;
    if ((r.videoPlays ?? 0) > 0 || (r.video3sViews ?? 0) > 0 || (r.thruplays ?? 0) > 0) {
      hasVideo = true;
    }
  }
  if (hasVideo) return "video";
  if (hasCarousel) return "carousel";
  if (hasImage) return "image";
  return "unknown";
}

function sumNullable(
  rows: DiagnosticRawMetaRow[],
  pick: (r: DiagnosticRawMetaRow) => number | null | undefined,
): number | null {
  let hasAny = false;
  let sum = 0;
  for (const r of rows) {
    const v = pick(r);
    if (v !== null && v !== undefined && Number.isFinite(v)) {
      hasAny = true;
      sum += v;
    }
  }
  return hasAny ? sum : null;
}

function detectWearoutOverTime(
  adRows: DiagnosticRawMetaRow[],
  linkedCheckouts: ConsolidatedCheckout[],
): boolean {
  const days = Array.from(
    new Set(adRows.filter((r) => r.impressions > 0 || r.spend > 0).map((r) => r.date)),
  ).sort();
  if (days.length < 4) return false;
  const mid = Math.floor(days.length / 2);
  const earlySet = new Set(days.slice(0, mid));
  const lateSet = new Set(days.slice(mid));

  const agg = (set: Set<string>) => {
    const sub = adRows.filter((r) => set.has(r.date));
    const spend = sub.reduce((a, r) => a + r.spend, 0);
    const imp = sub.reduce((a, r) => a + r.impressions, 0);
    const clicks = sub.reduce((a, r) => a + r.linkClicks, 0);
    const reachApprox = sub.reduce((a, r) => a + r.reach, 0);
    const freq = reachApprox > 0 ? imp / reachApprox : null;
    const ctr = imp > 0 ? (clicks / imp) * 100 : null;
    const purchases = linkedCheckouts.filter(
      (c) => c.status === "approved" && set.has(c.date),
    ).length;
    const cpa = purchases > 0 ? spend / purchases : null;
    return { freq, ctr, cpa, purchases, spend };
  };

  const e = agg(earlySet);
  const l = agg(lateSet);
  if (e.freq === null || l.freq === null || e.ctr === null || l.ctr === null) return false;
  const freqUp = l.freq > e.freq * 1.15;
  const ctrDown = l.ctr < e.ctr * 0.85;
  const cpaWorse =
    (e.cpa !== null && l.cpa !== null && l.cpa > e.cpa * 1.15) ||
    (e.purchases > 0 && l.purchases === 0 && l.spend > 0);
  return freqUp && ctrDown && cpaWorse;
}

export function computeRequiredConversionPct(
  spend: number,
  visits: number,
  cpaTarget: number | null | undefined,
): { pct: number | null; explanation: string | null } {
  if (!visits || visits <= 0 || !cpaTarget || cpaTarget <= 0 || spend < 0) {
    return { pct: null, explanation: null };
  }
  const exactCostPerVisit = spend / visits;
  const rawPct = (exactCostPerVisit / cpaTarget) * 100;
  if (!Number.isFinite(rawPct)) return { pct: null, explanation: null };
  const pct = roundHalfUp(rawPct, 2);
  const cpvDisp = fmtBrl(roundHalfUp(exactCostPerVisit, 2));
  const cpaDisp = fmtBrl(cpaTarget);
  const sampleCaveat =
    visits < 50
      ? " A amostra é pequena. Confira os custos antes de aumentar a verba."
      : "";
  return {
    pct,
    explanation: `Cada visita custou ${cpvDisp}. Nesse ritmo, ${fmtPct(pct)} das visitas precisariam virar compra para atingir a meta de ${cpaDisp}.${sampleCaveat}`,
  };
}

function resolveRoundScope(
  testRounds: DiagnosticTestRound[],
  selectedRoundId: string | null | undefined,
  dashboardId: string | null,
): DiagnosticTestRound | null {
  const scopedRounds = dashboardId
    ? testRounds.filter((r) => !r.dashboardId || r.dashboardId === dashboardId)
    : testRounds;
  if (selectedRoundId === "none") return null;
  if (selectedRoundId && selectedRoundId !== "auto") {
    return scopedRounds.find((r) => r.id === selectedRoundId) ?? null;
  }
  const runningRounds = scopedRounds.filter(
    (r) => r.status === "running" && r.participantAdKeys.length > 0,
  );
  if (runningRounds.length === 1) {
    return runningRounds[0];
  }
  return null;
}

export function evaluateDiagnosticV2(params: {
  input: DiagnosticEvaluationInput;
  profile: ProductFinancialProfileInput;
  economics: ProductFinancialEconomics;
  periodCheckouts: ConsolidatedCheckout[];
  exactMatchedCheckouts: ConsolidatedCheckout[];
  unattributedCheckouts: ConsolidatedCheckout[];
}): DiagnosticV2Report {
  const {
    input,
    profile,
    economics,
    periodCheckouts,
    exactMatchedCheckouts,
    unattributedCheckouts,
  } = params;

  const orgId = input.organizationId || "org";
  const refs = resolveV2References(profile);
  const attributionView: AttributionViewMode = input.attributionView;
  const hotmartApiError = input.hotmartHealth.api.status === "auth_error";
  const hotmartWebhookHealthy = input.hotmartHealth.webhook.status === "healthy";
  const hotmartCommercialBlind = hotmartApiError && !hotmartWebhookHealthy;

  const inferredCommercialHealthy =
    input.commercialIntegrationHealthy !== undefined
      ? input.commercialIntegrationHealthy
      : !hotmartCommercialBlind &&
        (hotmartWebhookHealthy ||
          input.hotmartHealth.api.status === "connected" ||
          input.orders.length > 0);

  const testRounds = input.testRounds ?? [];
  const activeRound = resolveRoundScope(
    testRounds,
    input.selectedRoundId,
    input.dashboardId,
  );
  const effectiveCpaTarget = profile.benchmarks.lowTicket ? (economics.cpaTarget === null ? null : Math.min(economics.cpaTarget, activeRound?.cpaTarget ?? Infinity)) : activeRound?.cpaTarget ?? economics.cpaTarget;
  const effectiveAdLimit = activeRound?.adSpendLimit ?? economics.adTestLimitEffective;

  // Separate ad-level rows vs campaign-only rows (never invent/prorate campaign rows into ads)
  let campaignOnlyRowsCount = 0;
  const allByCompositeKey = new Map<string, DiagnosticRawMetaRow[]>();

  for (const row of input.metaRows) {
    if (!row.adId) {
      campaignOnlyRowsCount += 1;
      continue;
    }
    const compKey = buildAdCompositeKey(row.organizationId || orgId, row.adAccountId, row.adId);
    const list = allByCompositeKey.get(compKey) ?? [];
    list.push(row);
    allByCompositeKey.set(compKey, list);
  }

  for (const rows of allByCompositeKey.values()) {
    rows.sort((a, b) => a.date.localeCompare(b.date));
  }

  const allCandidateAds = Array.from(allByCompositeKey.entries()).map(([compositeKey, rows]) => {
    const first = rows[0];
    const last = rows[rows.length - 1];
    const op = classifyOperationalStatus(last.effectiveStatus, last.status);
    return {
      compositeKey,
      adId: String(first.adId),
      adName: String(first.adName ?? first.adId),
      adAccountId: String(first.adAccountId),
      adAccountName: String(first.adAccountName ?? first.adAccountId),
      campaignId: String(first.campaignId),
      campaignName: String(first.campaignName),
      effectiveStatus: op.effectiveStatus,
    };
  });

  // Apply filter selections (campaign, adset, specific adKeys, statusFilter, or activeRound participants)
  const statusFilter: AdStatusFilter = input.statusFilter ?? "active";
  const roundParticipantSet = activeRound
    ? new Set(activeRound.participantAdKeys)
    : null;

  let activeRoundLedger: ActiveRoundLedger | null = null;
  const roundProgressByComposite = new Map<string, CreativeRoundProgress>();

  if (activeRound) {
    const historyPool = input.roundHistoryMetaRows ?? [];
    const roundEndLimit = activeRound.endedAt && activeRound.endedAt < input.until
      ? activeRound.endedAt
      : input.until;

    const perAdPeriodSpend = new Map<string, number>();
    const perAdCumCents = new Map<string, number>();
    const perAdInfo = new Map<
      string,
      {
        adId: string;
        adName: string;
        latestDate: string;
        isPaused: boolean;
        isArchived: boolean;
      }
    >();

    // Index dates covered by period metaRows per ad so roundHistoryMetaRows never double-counts
    const coveredPeriodDates = new Map<string, Set<string>>();

    for (const row of input.metaRows) {
      if (!row.adId) continue;
      const compKey = buildAdCompositeKey(row.organizationId || orgId, row.adAccountId, row.adId);
      if (!roundParticipantSet?.has(compKey) && !roundParticipantSet?.has(row.adId)) continue;
      if (row.date >= activeRound.startedAt && row.date <= roundEndLimit) {
        const cents = toCents(row.spend);
        perAdPeriodSpend.set(compKey, (perAdPeriodSpend.get(compKey) ?? 0) + cents);
        perAdCumCents.set(compKey, (perAdCumCents.get(compKey) ?? 0) + cents);
        const set = coveredPeriodDates.get(compKey) ?? new Set<string>();
        set.add(row.date);
        coveredPeriodDates.set(compKey, set);
      }
      const prevInfo = perAdInfo.get(compKey);
      if (!prevInfo || row.date >= prevInfo.latestDate) {
        const op = classifyOperationalStatus(row.effectiveStatus, row.status);
        perAdInfo.set(compKey, {
          adId: String(row.adId),
          adName: String(row.adName ?? row.adId),
          latestDate: row.date,
          isPaused: op.isPaused,
          isArchived: op.isArchived,
        });
      }
    }

    for (const row of historyPool) {
      if (!row.adId) continue;
      const compKey = buildAdCompositeKey(row.organizationId || orgId, row.adAccountId, row.adId);
      if (!roundParticipantSet?.has(compKey) && !roundParticipantSet?.has(row.adId)) continue;
      if (row.date < activeRound.startedAt || row.date > roundEndLimit) continue;
      const alreadyCovered = coveredPeriodDates.get(compKey)?.has(row.date) ?? false;
      if (alreadyCovered) continue;
      perAdCumCents.set(compKey, (perAdCumCents.get(compKey) ?? 0) + toCents(row.spend));
      const prevInfo = perAdInfo.get(compKey);
      if (!prevInfo || row.date >= prevInfo.latestDate) {
        const op = classifyOperationalStatus(row.effectiveStatus, row.status);
        perAdInfo.set(compKey, {
          adId: String(row.adId),
          adName: String(row.adName ?? row.adId),
          latestDate: row.date,
          isPaused: op.isPaused,
          isArchived: op.isArchived,
        });
      }
    }

    const isPartialHistory = Boolean(
      input.accountEarliestMetaDate && input.accountEarliestMetaDate > activeRound.startedAt,
    );

    const participants: RoundLedgerParticipant[] = [];
    let totalRoundPeriodCents = 0;
    let totalRoundCumCents = 0;
    let hiddenPausedCount = 0;

    for (const partKey of activeRound.participantAdKeys) {
      const matchedEntry = Array.from(perAdInfo.entries()).find(
        ([ck, info]) => ck === partKey || info.adId === partKey,
      );
      const effectiveKey = matchedEntry ? matchedEntry[0] : partKey;
      const info = matchedEntry
        ? matchedEntry[1]
        : { adId: partKey, adName: partKey, latestDate: "", isPaused: false, isArchived: false };

      if ((info.isPaused || info.isArchived) && statusFilter === "active") {
        hiddenPausedCount += 1;
      }

      const pCents = perAdPeriodSpend.get(effectiveKey) ?? 0;
      const cCents = perAdCumCents.get(effectiveKey) ?? 0;
      totalRoundPeriodCents += pCents;
      totalRoundCumCents += cCents;

      const adLimitCents =
        activeRound.adSpendLimit !== null && activeRound.adSpendLimit > 0
          ? toCents(activeRound.adSpendLimit)
          : null;
      const remainingCents =
        adLimitCents !== null ? Math.max(0, adLimitCents - cCents) : null;
      const exceededCents =
        adLimitCents !== null && cCents > adLimitCents ? cCents - adLimitCents : 0;

      const pSpend = fromCents(pCents);
      const cSpend = fromCents(cCents);
      const remaining = remainingCents !== null ? fromCents(remainingCents) : null;
      const exceeded = fromCents(exceededCents);

      participants.push({
        compositeKey: effectiveKey,
        adId: info.adId,
        adName: info.adName,
        isPaused: info.isPaused,
        isArchived: info.isArchived,
        periodSpend: pSpend,
        cumulativeSpend: cSpend,
        adLimit: activeRound.adSpendLimit,
        remainingBalance: remaining,
        exceededAmount: exceeded,
        isPartialHistory,
      });

      roundProgressByComposite.set(effectiveKey, {
        roundId: activeRound.id,
        roundName: activeRound.name,
        periodSpend: pSpend,
        cumulativeSpend: cSpend,
        adLimit: activeRound.adSpendLimit,
        remainingBalance: remaining,
        exceededAmount: exceeded,
        pctUsed:
          activeRound.adSpendLimit && activeRound.adSpendLimit > 0
            ? Math.min(999, roundHalfUp((cSpend / activeRound.adSpendLimit) * 100, 1))
            : null,
        isPartialHistory,
      });
    }

    const totalLimitCents =
      activeRound.totalSpendLimit !== null && activeRound.totalSpendLimit > 0
        ? toCents(activeRound.totalSpendLimit)
        : null;
    const totalRemainingCents =
      totalLimitCents !== null ? Math.max(0, totalLimitCents - totalRoundCumCents) : null;
    const totalExceededCents =
      totalLimitCents !== null && totalRoundCumCents > totalLimitCents
        ? totalRoundCumCents - totalLimitCents
        : 0;

    activeRoundLedger = {
      round: activeRound,
      periodSpend: fromCents(totalRoundPeriodCents),
      cumulativeSpend: fromCents(totalRoundCumCents),
      totalLimit: activeRound.totalSpendLimit,
      totalRemainingBalance:
        totalRemainingCents !== null ? fromCents(totalRemainingCents) : null,
      totalExceededAmount: fromCents(totalExceededCents),
      isPartialHistory,
      hiddenPausedParticipantsCount: hiddenPausedCount,
      hiddenPausedNotice:
        hiddenPausedCount > 0
          ? `${hiddenPausedCount} anúncio(s) da rodada já estão pausados e foram preservados no acumulado do teste.`
          : null,
      participants,
    };
  }

  let pausedInFilterCount = 0;
  let archivedInFilterCount = 0;

  const filteredEntries = Array.from(allByCompositeKey.entries()).filter(
    ([compositeKey, rows]) => {
      const first = rows[0];
      const last = rows[rows.length - 1];
      if (input.selectedCampaignId && input.selectedCampaignId !== "all" && first.campaignId !== input.selectedCampaignId) {
        return false;
      }
      if (input.selectedAdsetId && input.selectedAdsetId !== "all" && first.adsetId !== input.selectedAdsetId) {
        return false;
      }
      if (
        input.selectedAdKeys &&
        input.selectedAdKeys.length > 0 &&
        !input.selectedAdKeys.includes(compositeKey) &&
        !input.selectedAdKeys.includes(String(first.adId))
      ) {
        return false;
      }

      const op = classifyOperationalStatus(last.effectiveStatus, last.status);

      if (op.isArchived && statusFilter !== "with_archived") {
        archivedInFilterCount += 1;
        return false;
      }

      if (roundParticipantSet) {
        const inRound =
          roundParticipantSet.has(compositeKey) ||
          roundParticipantSet.has(String(first.adId));
        if (!inRound) return false;
      }

      if (statusFilter === "active" && !op.isActive) {
        if (op.isPaused) pausedInFilterCount += 1;
        return false;
      }
      if (statusFilter === "paused" && !op.isPaused) {
        return false;
      }
      return true;
    },
  );

  // Eligible approved main orders in the period BEFORE attribution filter (for exact UTM coverage)
  const eligibleApprovedOrders = periodCheckouts.filter((c) => c.status === "approved");
  const exactMatchedApprovedOrders = exactMatchedCheckouts.filter((c) => c.status === "approved");

  const utmCoverage: UtmCoverageSummary =
    eligibleApprovedOrders.length === 0
      ? {
          eligibleMainOrdersTotal: 0,
          eligibleExactMatchedOrders: 0,
          coveragePct: null,
          labelPtBr: "—",
          integrationCoveragePtBr: hotmartCommercialBlind
            ? "Integração Hotmart com erro de autenticação (401) e sem webhook recente"
            : inferredCommercialHealthy
              ? "Integração comercial pronta · aguarda pedidos no período"
              : "Fonte comercial ainda não confirmada neste recorte",
        }
      : {
          eligibleMainOrdersTotal: eligibleApprovedOrders.length,
          eligibleExactMatchedOrders: exactMatchedApprovedOrders.length,
          coveragePct: roundHalfUp(
            (exactMatchedApprovedOrders.length / eligibleApprovedOrders.length) * 100,
            1,
          ),
          labelPtBr: `${exactMatchedApprovedOrders.length} de ${eligibleApprovedOrders.length} (${Math.round(
            (exactMatchedApprovedOrders.length / eligibleApprovedOrders.length) * 100,
          )}%)`,
          integrationCoveragePtBr: hotmartCommercialBlind
            ? "API Hotmart em erro 401 — cobertura parcial apenas via Webhook"
            : inferredCommercialHealthy
              ? "Recebimento de pedidos ativo"
              : "Integração comercial não confirmada",
        };

  const approvedUnattributed = unattributedCheckouts.filter((c) => c.status === "approved");
  const unattributedSalesCount = approvedUnattributed.length;
  const unattributedSalesNet = fromCents(
    approvedUnattributed.reduce((acc, c) => acc + toCents(c.netTotal), 0),
  );

  // Pre-build creative rows
  const creatives: CreativeDiagnosticRow[] = [];
  let totSpendCents = 0;
  let totImpressions = 0;
  let totLinkClicks = 0;
  let totVisits = 0;
  let totCheckoutsSum = 0;
  let totIcMeasuredAny = false;
  let totReportedPurchases = 0;
  let totPurchasesAvailable = false;
  let totMatchedNetCents = 0;
  let totMetaPurchaseValueCents = 0;
  let totLinkedMainOrders = 0;

  for (const [compositeKey, rows] of filteredEntries) {
    const first = rows[0];
    const last = rows[rows.length - 1];
    const adId = String(first.adId);
    const adName = String(first.adName ?? adId);
    const adAccountId = String(first.adAccountId);
    const adAccountName = String(first.adAccountName ?? adAccountId);
    const campaignId = String(first.campaignId);
    const campaignName = String(first.campaignName);
    const adsetId = first.adsetId ? String(first.adsetId) : null;
    const adsetName = first.adsetName ? String(first.adsetName) : null;
    const effOrg = first.organizationId || orgId;
    const op = classifyOperationalStatus(last.effectiveStatus, last.status);
    const effStatus = op.effectiveStatus;
    const isArchived = op.isArchived;
    const isPaused = op.isPaused;
    const pausedAt = last.pausedAt ? String(last.pausedAt) : null;

    let spendCents = 0;
    let impressions = 0;
    let linkClicks = 0;
    let visits = 0;
    const distinctDeliveryDates = new Set<string>();

    for (const r of rows) {
      spendCents += toCents(r.spend);
      impressions += Math.round(Number(r.impressions || 0));
      linkClicks += Math.round(Number(r.linkClicks || 0));
      visits += Math.round(Number(r.landingPageViews || 0));
      if (r.impressions > 0 || r.spend > 0) {
        distinctDeliveryDates.add(r.date);
      }
    }

    const spend = fromCents(spendCents);
    const outbound = resolveOutboundAvailability(rows);
    const outboundClicks = outbound.sum;

    const anyExplicitIcFalse = rows.some((r) => r.icMeasured === false);
    const allIcNull = rows.every(
      (r) => r.initiateCheckout === null || r.initiateCheckout === undefined,
    );
    const rawIcSum = rows.reduce((acc, r) => acc + Math.round(Number(r.initiateCheckout ?? 0)), 0);
    const icMeasured =
      !anyExplicitIcFalse &&
      !allIcNull &&
      !(input.icTrackingConfigured === false && rawIcSum === 0);
    const checkouts = icMeasured ? rawIcSum : null;

    const cpm = impressions > 0 ? roundHalfUp((spend * 1000) / impressions, 2) : null;
    const ctrLink = impressions > 0 ? roundHalfUp((linkClicks / impressions) * 100, 2) : null;
    const cpcLink = linkClicks > 0 ? roundHalfUp(spend / linkClicks, 2) : null;
    const costPerVisit = visits > 0 ? roundHalfUp(spend / visits, 2) : null;

    const connectDenom = outboundClicks !== null ? outboundClicks : linkClicks > 0 ? linkClicks : null;
    const connectRateIsApprox = outboundClicks === null && linkClicks > 0;
    const connectRate =
      connectDenom !== null && connectDenom > 0
        ? roundHalfUp((visits / connectDenom) * 100, 2)
        : null;

    const pageToIcRate =
      icMeasured && checkouts !== null && visits > 0
        ? roundHalfUp((checkouts / visits) * 100, 2)
        : null;
    const costPerIc =
      icMeasured && checkouts !== null && checkouts > 0
        ? roundHalfUp(spend / checkouts, 2)
        : null;

    const creativeFormat = resolveFormat(rows);
    const isVideo = creativeFormat === "video";
    const videoPlays = isVideo ? sumNullable(rows, (r) => r.videoPlays) : null;
    const video3s = isVideo ? sumNullable(rows, (r) => r.video3sViews) : null;
    const thruplays = isVideo ? sumNullable(rows, (r) => r.thruplays) : null;
    const videoP100 = isVideo ? sumNullable(rows, (r) => r.videoP100) : null;
    const videoDurationSec =
      rows.find((r) => r.videoDurationSec !== null && r.videoDurationSec !== undefined)
        ?.videoDurationSec ?? null;
    const isShortVideo = Boolean(isVideo && videoDurationSec !== null && videoDurationSec < 15);

    const hookRate =
      isVideo && video3s !== null && impressions > 0
        ? roundHalfUp((video3s / impressions) * 100, 2)
        : null;
    const holdRate15s =
      isVideo && !isShortVideo && thruplays !== null && video3s !== null && video3s > 0
        ? roundHalfUp((thruplays / video3s) * 100, 2)
        : null;
    const shortVideoCompletionRate =
      isVideo && isShortVideo
        ? (() => {
            const comp = videoP100 ?? thruplays;
            const denom = videoPlays ?? video3s;
            return comp !== null && denom !== null && denom > 0
              ? roundHalfUp((comp / denom) * 100, 2)
              : null;
          })()
        : null;

    // Match checkouts strictly via compositeKey (or fallback only if matchedAccountId matches!)
    const adPeriodCheckouts = exactMatchedCheckouts.filter(
      (c) =>
        c.matchedAdCompositeKey === compositeKey ||
        (!c.matchedAdCompositeKey &&
          c.matchedAdId === adId &&
          (!c.matchedAccountId || c.matchedAccountId === adAccountId)),
    );
    const linkedApproved = adPeriodCheckouts.filter((c) => c.status === "approved");
    const linkedPending = adPeriodCheckouts.filter((c) => c.status === "pending");
    const linkedRefunds = adPeriodCheckouts.filter(
      (c) => c.status === "refunded" || c.status === "chargeback",
    );

    const linkedMainOrders = linkedApproved.length;
    const linkedItemsSold = linkedApproved.reduce((acc, c) => acc + c.itemsCount, 0);
    const linkedPendingPixCount = linkedPending.length;
    const linkedPendingPixValue = fromCents(
      linkedPending.reduce((acc, c) => acc + toCents(c.netTotal), 0),
    );
    const linkedRefundsCount = linkedRefunds.length;

    const grossCents = linkedApproved.reduce((acc, c) => acc + toCents(c.grossTotal), 0);
    const netCents = linkedApproved.reduce((acc, c) => acc + toCents(c.netTotal), 0);
    const grossRevenue = fromCents(grossCents);
    const linkedNetRevenue = fromCents(netCents);

    const metaPurchasesSum = sumNullable(rows, (r) => r.metaPurchases);
    const metaPurchaseValueSum = sumNullable(rows, (r) => r.metaPurchaseValue);

    let reportedPurchases: number | null = null;
    let reportedPurchasesSourceLabel = "Hotmart (UTM Exata)";
    let netRevenue: number | null = null;

    if (attributionView === "meta_pixel") {
      reportedPurchasesSourceLabel = "Pixel Meta (informado)";
      reportedPurchases = metaPurchasesSum;
      netRevenue = metaPurchaseValueSum !== null ? roundHalfUp(metaPurchaseValueSum, 2) : null;
    } else if (!inferredCommercialHealthy) {
      reportedPurchasesSourceLabel = "Integração comercial indisponível";
      reportedPurchases = null;
      netRevenue = null;
    } else {
      reportedPurchasesSourceLabel = "Hotmart (vinculadas)";
      reportedPurchases = linkedMainOrders;
      netRevenue = linkedNetRevenue;
    }

    const activeSalesCount = reportedPurchases;
    const observedCpa =
      activeSalesCount !== null && activeSalesCount > 0
        ? roundHalfUp(spend / activeSalesCount, 2)
        : null;
    const grossRoas =
      grossRevenue > 0 && spend > 0 ? roundHalfUp(grossRevenue / spend, 2) : null;
    const netRoas =
      netRevenue !== null && spend > 0 ? roundHalfUp(netRevenue / spend, 2) : null;
    const ticketNet =
      linkedMainOrders > 0 ? roundHalfUp(linkedNetRevenue / linkedMainOrders, 2) : null;

    const adEcon = computeProductEconomics(
      {
        ...profile,
        cpaTarget: effectiveCpaTarget,
        adTestLimit: effectiveAdLimit,
      },
      spend,
      netRevenue ?? 0,
      activeSalesCount ?? 0,
      safeRatio(grossRevenue, linkedMainOrders),
      safeRatio(linkedNetRevenue, linkedMainOrders),
    );

    const contributionResult =
      netRevenue === null
        ? null
        : roundHalfUp(
            netRevenue -
              (activeSalesCount ?? 0) * adEcon.additionalVariableCostC -
              spend * adEcon.mediaCostMultiplierF,
            2,
          );

    const checkoutConversionRate =
      icMeasured &&
      checkouts !== null &&
      checkouts > 0 &&
      reportedPurchases !== null
        ? roundHalfUp((reportedPurchases / checkouts) * 100, 2)
        : null;

    const roundProgress = roundProgressByComposite.get(compositeKey) ?? null;

    // Platform budget vs round check
    const rawPlatformBudget = Number(last.budget ?? 0);
    const platformBudget = rawPlatformBudget > 0 ? rawPlatformBudget : null;
    const bt = (last.budgetType ?? "").toUpperCase();
    const platformBudgetLevel: CreativeDiagnosticRow["platformBudgetLevel"] =
      bt === "CBO"
        ? "campanha (CBO)"
        : bt === "ABO"
          ? "conjunto (ABO)"
          : "não informado";
    let budgetCheckWarning: string | null = null;
    if (
      platformBudget !== null &&
      activeRound?.plannedDailyBudgetPerAd &&
      platformBudgetLevel === "conjunto (ABO)" &&
      Math.abs(platformBudget - activeRound.plannedDailyBudgetPerAd) >= 0.5
    ) {
      budgetCheckWarning = `Conferir orçamento: conjunto na Meta mostra ${fmtBrl(platformBudget)}/dia e a rodada planejou ${fmtBrl(activeRound.plannedDailyBudgetPerAd)}/dia por anúncio.`;
    } else if (platformBudget !== null && platformBudgetLevel === "campanha (CBO)") {
      budgetCheckWarning = `Orçamento configurado em nível de campanha (CBO: ${fmtBrl(platformBudget)}) — a Meta distribui a verba dinamicamente entre criativos.`;
    }

    const sortedDates = Array.from(distinctDeliveryDates).sort();
    const deliveryDaysCount = sortedDates.length;
    const lastDeliveryDate = sortedDates[sortedDates.length - 1] ?? null;

    // Attribution open check when recently delivered
    const saleDaysCount = new Set(linkedApproved.map((c) => c.date)).size;
    const isWearout = detectWearoutOverTime(rows, adPeriodCheckouts);
    const effectiveSpendForLimit = roundProgress ? roundProgress.cumulativeSpend : spend;

    const reqConv = computeRequiredConversionPct(spend, visits, effectiveCpaTarget);

    // Decision engine v2 (Section 8)
    const decision = buildCreativeDecisionV2({
      adName,
      spend,
      effectiveSpendForLimit,
      roundLimit: roundProgress?.adLimit ?? effectiveAdLimit,
      inRound: Boolean(roundProgress),
      impressions,
      linkClicks,
      outboundClicks,
      visits,
      cpm,
      ctrLink,
      cpcLink,
      costPerVisit,
      connectRate,
      icMeasured,
      checkouts,
      pageToIcRate,
      costPerIc,
      creativeFormat,
      hookRate,
      holdRate15s,
      shortVideoCompletionRate,
      isShortVideo,
      reportedPurchases,
      linkedMainOrders,
      saleDaysCount,
      linkedPendingPixCount,
      linkedPendingPixValue,
      observedCpa,
      cpaTarget: effectiveCpaTarget,
      cpaBreakEven: adEcon.cpaBreakEven,
      contributionResult,
      isPaused,
      isArchived,
      pausedAt,
      deliveryDaysCount,
      commercialIntegrationHealthy: inferredCommercialHealthy,
      hotmartApiError,
      unattributedSalesCount,
      attributionView,
      isWearout,
      refs,
      requiredConversionPct: reqConv.pct,
      requiredConversionExplanation: reqConv.explanation,
    });

    const headerExplains = buildHeaderExplainabilities({
      adName,
      spend,
      impressions,
      linkClicks,
      visits,
      cpm,
      ctrLink,
      cpcLink,
      costPerVisit,
      refs,
    });

    const detailSections = buildCreativeDetailSections({
      adName,
      creativeFormat,
      spend,
      impressions,
      linkClicks,
      outboundClicks,
      visits,
      cpm,
      ctrLink,
      cpcLink,
      costPerVisit,
      connectRate,
      connectRateIsApprox,
      icMeasured,
      checkouts,
      pageToIcRate,
      costPerIc,
      hookRate,
      holdRate15s,
      shortVideoCompletionRate,
      isShortVideo,
      reportedPurchases,
      linkedMainOrders,
      linkedItemsSold,
      linkedPendingPixCount,
      linkedPendingPixValue,
      linkedRefundsCount,
      checkoutConversionRate,
      grossRevenue,
      netRevenue,
      observedCpa,
      grossRoas,
      netRoas,
      ticketNet,
      contributionResult,
      isPartialCost: adEcon.isPartialCostMode,
      economics: adEcon,
      effectiveCpaTarget,
      unattributedSalesCount,
      telemetryAvailable: (input.telemetryEvents?.length ?? 0) > 0,
      decision,
      refs,
    });

    creatives.push({
      compositeKey,
      organizationId: effOrg,
      adAccountId,
      adAccountName,
      campaignId,
      campaignName,
      adsetId,
      adsetName,
      adId,
      adName,
      effectiveStatus: effStatus,
      isPaused,
      isArchived,
      pausedAt,
      creativeFormat,
      thumbnailUrl: rows.find((r) => r.thumbnailUrl)?.thumbnailUrl ?? null,
      videoDurationSec,
      deliveryDaysCount,
      lastDeliveryDate,
      platformBudget,
      platformBudgetLevel,
      budgetCheckWarning,
      roundProgress,
      spendCents,
      spend,
      impressions,
      linkClicks,
      outboundClicks,
      visits,
      cpm,
      ctrLink,
      cpcLink,
      costPerVisit,
      connectRate,
      connectRateIsApprox,
      icMeasured,
      checkouts,
      pageToIcRate,
      costPerIc,
      hookRate,
      holdRate15s,
      shortVideoCompletionRate,
      isShortVideo,
      reportedPurchases,
      reportedPurchasesSourceLabel,
      linkedMainOrders,
      linkedItemsSold,
      linkedPendingPixCount,
      linkedPendingPixValue,
      linkedRefundsCount,
      checkoutConversionRate,
      grossRevenue,
      netRevenue,
      observedCpa,
      grossRoas,
      netRoas,
      ticketNet,
      contributionResult,
      isPartialCost: adEcon.isPartialCostMode,
      decision,
      detailSections,
      headerExplains,
    });

    totSpendCents += spendCents;
    totImpressions += impressions;
    totLinkClicks += linkClicks;
    totVisits += visits;
    if (icMeasured && checkouts !== null) {
      totIcMeasuredAny = true;
      totCheckoutsSum += checkouts;
    }
    if (reportedPurchases !== null) {
      totPurchasesAvailable = true;
      totReportedPurchases += reportedPurchases;
    }
    if (netRevenue !== null && attributionView === "meta_pixel") {
      totMetaPurchaseValueCents += toCents(netRevenue);
    }
    totMatchedNetCents += netCents;
    totLinkedMainOrders += linkedMainOrders;
  }

  creatives.sort((a, b) => b.spendCents - a.spendCents);

  // Totals computed strictly from numerators & denominators
  const totSpend = fromCents(totSpendCents);
  const totals: CreativeTableTotals = {
    adsCount: creatives.length,
    spendCents: totSpendCents,
    spend: totSpend,
    impressions: totImpressions,
    linkClicks: totLinkClicks,
    visits: totVisits,
    cpm: totImpressions > 0 ? roundHalfUp((totSpend * 1000) / totImpressions, 2) : null,
    ctrLink: totImpressions > 0 ? roundHalfUp((totLinkClicks / totImpressions) * 100, 2) : null,
    cpcLink: totLinkClicks > 0 ? roundHalfUp(totSpend / totLinkClicks, 2) : null,
    costPerVisit: totVisits > 0 ? roundHalfUp(totSpend / totVisits, 2) : null,
    checkouts: totIcMeasuredAny ? totCheckoutsSum : null,
    reportedPurchases: totPurchasesAvailable ? totReportedPurchases : null,
    reportedPurchasesSourceLabel:
      attributionView === "meta_pixel"
        ? "Pixel Meta (informado)"
        : !inferredCommercialHealthy
          ? "Integração comercial indisponível"
          : "Hotmart (vinculadas)",
  };

  // Compute Scope 5 KPIs cleanly
  const scopeTotalCampaignLinkedApproved = exactMatchedApprovedOrders.length;
  let kpiSales: number | null = null;
  let kpiNetRevenue: number | null = null;
  let kpiSourceLabel = "Hotmart (vendas vinculadas)";

  if (attributionView === "meta_pixel") {
    kpiSourceLabel = "Pixel Meta";
    kpiSales = totPurchasesAvailable ? totReportedPurchases : null;
    kpiNetRevenue = totPurchasesAvailable ? fromCents(totMetaPurchaseValueCents) : null;
  } else if (!inferredCommercialHealthy) {
    kpiSourceLabel = "Fonte comercial indisponível";
    kpiSales = null;
    kpiNetRevenue = null;
  } else if (attributionView === "fallback_commercial") {
    kpiSourceLabel = "Hotmart (comercial total do recorte)";
    kpiSales = totLinkedMainOrders + unattributedSalesCount;
    kpiNetRevenue = fromCents(totMatchedNetCents) + unattributedSalesNet;
  } else {
    kpiSales =
      creatives.length > 0 && creatives.length === allCandidateAds.length
        ? Math.max(totLinkedMainOrders, scopeTotalCampaignLinkedApproved)
        : totLinkedMainOrders;
    const matchedAllCents = exactMatchedApprovedOrders.reduce(
      (acc, c) => acc + toCents(c.netTotal),
      0,
    );
    kpiNetRevenue =
      creatives.length === allCandidateAds.length
        ? fromCents(matchedAllCents)
        : fromCents(totMatchedNetCents);
  }

  const kpiCpa =
    kpiSales !== null && kpiSales > 0 && totSpend > 0
      ? roundHalfUp(totSpend / kpiSales, 2)
      : null;

  const kpiResult =
    kpiNetRevenue === null
      ? null
      : roundHalfUp(
          kpiNetRevenue -
            (kpiSales ?? 0) * economics.additionalVariableCostC -
            totSpend * economics.mediaCostMultiplierF,
          2,
        );

  const partialDayLabel = input.isPartialDay ? " (dia parcial)" : "";
  const statusPhrase =
    activeRound
      ? `Rodada "${activeRound.name}"`
      : statusFilter === "active"
        ? `${creatives.length} anúncio(s) ativo(s)`
        : statusFilter === "paused"
          ? `${creatives.length} anúncio(s) pausado(s)`
          : `${creatives.length} anúncio(s)`;
  const viewPhrase =
    attributionView === "exact_utm"
      ? "Somente vendas vinculadas"
      : attributionView === "fallback_commercial"
        ? "Modo comercial (inclui vendas sem anúncio)"
        : "Compras atribuídas pela Meta";

  const scopeDescriptionPtBr = `${statusPhrase} • ${input.since} a ${input.until}${partialDayLabel} • ${viewPhrase}`;

  const fiveKpis: DiagnosticFiveKpis = {
    mediaSpend: totSpend,
    attributedSales: kpiSales,
    attributedSalesSourceLabel: kpiSourceLabel,
    unattributedSalesCount,
    unattributedSalesNet,
    cpa: kpiCpa,
    cpaTarget: effectiveCpaTarget,
    attributedNetRevenue: kpiNetRevenue,
    resultAfterCosts: kpiResult,
    isPartialCost: economics.isPartialCostMode,
    unattributedCaveat:
      unattributedSalesCount > 0 && attributionView === "exact_utm"
        ? `${unattributedSalesCount} ${unattributedSalesCount === 1 ? "venda sem anúncio identificado" : "vendas sem anúncio identificado"} (${fmtBrl(unattributedSalesNet)} fora do atribuído)`
        : null,
    scopeDescriptionPtBr,
  };

  const verdict = buildTopVerdictV2({
    creatives,
    totals,
    fiveKpis,
    activeRoundLedger,
    utmCoverage,
    commercialIntegrationHealthy: inferredCommercialHealthy,
    hotmartApiError,
    cpaTarget: effectiveCpaTarget,
    pausedAdsAvailableCount: pausedInFilterCount,
    profile,
  });

  // Equal-duration historical period comparison (for Tab 2 Histórico)
  let periodComparison: PeriodComparisonSummary | null = null;
  if (input.previousPeriodMetaRows) {
    const scope = campaignIdFromProfile(profile);
    const previousRows = input.previousPeriodMetaRows.filter(r => !scope || r.campaignId === scope);
    const prevSpend = fromCents(
      previousRows.reduce((a, r) => a + toCents(r.spend), 0),
    );
    const prevVisits = previousRows.reduce(
      (a, r) => a + Math.round(Number(r.landingPageViews || 0)),
      0,
    );
    const prevOrders = reconcileOrders(input.previousPeriodOrders ?? []);
    const prevCheckouts = consolidateAndMatchCheckouts(
      prevOrders,
      input.previousPeriodMetaRows,
      profile.attributionWindowDays,
      orgId,
    ).filter((c) => c.status === "approved" && (!scope || (c.attributionState === "matched_entity" && c.matchedCampaignId === scope)));
    const prevMatched = prevCheckouts.filter((c) => c.attributionState === "matched_entity");
    const prevPurchases = inferredCommercialHealthy
      ? attributionView === "fallback_commercial"
        ? prevCheckouts.length
        : prevMatched.length
      : null;
    const prevNetRev = inferredCommercialHealthy
      ? fromCents(
          (attributionView === "fallback_commercial" ? prevCheckouts : prevMatched).reduce(
            (a, c) => a + toCents(c.netTotal),
            0,
          ),
        )
      : null;

    const covStart = profile.commercialCoverageStart ?? null;
    const hasCoverageGap = Boolean(
      covStart && input.previousPeriodMetaRows.some((r) => r.date < covStart),
    );

    const startMs = new Date(`${input.since.slice(0, 10)}T00:00:00Z`).getTime();
    const endMs = new Date(`${input.until.slice(0, 10)}T00:00:00Z`).getTime();
    const daysCount = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);

    periodComparison = {
      daysCount,
      currentLabel: `${input.since} a ${input.until}`,
      previousLabel: `${daysCount} dia(s) anteriores`,
      currentSpend: totSpend,
      previousSpend: prevSpend,
      spendDeltaPct:
        prevSpend > 0 ? roundHalfUp(((totSpend - prevSpend) / prevSpend) * 100, 1) : null,
      currentVisits: totVisits,
      previousVisits: prevVisits,
      currentPurchases: kpiSales,
      previousPurchases: prevPurchases,
      currentNetRevenue: kpiNetRevenue,
      previousNetRevenue: prevNetRev,
      coverageCompatible: !hasCoverageGap && !hotmartCommercialBlind,
      coverageWarning: hasCoverageGap
        ? `Cobertura comercial iniciada em ${covStart}: o período anterior tem dias sem pedidos importados.`
        : hotmartCommercialBlind
          ? "Comparação financeira limitada por erro 401 na API Hotmart."
          : null,
    };
  }

  const distinctMaterialNames = new Set(
    creatives.map((c) => c.adName.trim().toLowerCase()),
  ).size;

  return {
    engineVersion: ENGINE_V2_VERSION,
    references: refs,
    activeRoundId: activeRound?.id ?? null,
    activeRoundLedger,
    allCandidateAds,
    emptyActiveState: {
      isEmptyActive: creatives.length === 0,
      pausedAdsAvailableCount: pausedInFilterCount,
      archivedAdsAvailableCount: archivedInFilterCount,
      hasHistoricalDelivery: pausedInFilterCount > 0 || archivedInFilterCount > 0,
    },
    campaignOnlyRowsCount,
    fiveKpis,
    utmCoverage,
    verdict,
    creatives,
    totals,
    periodComparison,
    materialGroupsCount: distinctMaterialNames,
  };
}

function buildCreativeDecisionV2(p: {
  adName: string;
  spend: number;
  effectiveSpendForLimit: number;
  roundLimit: number | null;
  inRound: boolean;
  impressions: number;
  linkClicks: number;
  outboundClicks: number | null;
  visits: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  costPerVisit: number | null;
  connectRate: number | null;
  icMeasured: boolean;
  checkouts: number | null;
  pageToIcRate: number | null;
  costPerIc: number | null;
  creativeFormat: CreativeFormat;
  hookRate: number | null;
  holdRate15s: number | null;
  shortVideoCompletionRate: number | null;
  isShortVideo: boolean;
  reportedPurchases: number | null;
  linkedMainOrders: number;
  saleDaysCount: number;
  linkedPendingPixCount: number;
  linkedPendingPixValue: number;
  observedCpa: number | null;
  cpaTarget: number | null;
  cpaBreakEven: number | null;
  contributionResult: number | null;
  isPaused: boolean;
  isArchived: boolean;
  pausedAt: string | null;
  deliveryDaysCount: number;
  commercialIntegrationHealthy: boolean;
  hotmartApiError: boolean;
  unattributedSalesCount: number;
  attributionView: AttributionViewMode;
  isWearout: boolean;
  refs: V2TriageReferences;
  requiredConversionPct: number | null;
  requiredConversionExplanation: string | null;
}): CreativeDecisionV2 {
  const clicksForArrival = p.outboundClicks ?? p.linkClicks;
  const observed = [
    `Gasto: ${fmtBrl(p.spend)}`,
    `CPM: ${p.cpm !== null ? fmtBrl(p.cpm) : "—"}`,
    `CTR de link: ${p.ctrLink !== null ? fmtPct(p.ctrLink) : "—"}`,
    `Visitas: ${p.visits}`,
  ];
  const baseLimitReached = p.roundLimit !== null && p.effectiveSpendForLimit >= p.roundLimit;

  // 1. Sem entrega no período
  if (p.impressions === 0 && p.spend === 0) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_no_delivery",
      situation: p.isPaused ? "Pausado" : "Sem entrega",
      situationTone: "neutral",
      preliminaryNote: null,
      priorityDomain: "dados",
      confidence: "baixa",
      confidenceReason: "Zero impressões e zero gasto no recorte atual.",
      recommendPause: false,
      headline: p.isPaused ? "Anúncio pausado e sem veiculação neste período" : "Sem entrega no período",
      explanation: p.isPaused
        ? `Anúncio está pausado${p.pausedAt ? ` desde ${p.pausedAt.slice(0, 10)}` : ""} e não gerou impressões nessas datas.`
        : "Não houve entrega nem gasto registrado nesse período; confira orçamento, datas ou status no Meta Ads.",
      nextAction: p.isPaused
        ? "Acompanhe vendas tardias se houve entrega recente ou compare em janela com veiculação."
        : "Verifique datas, orçamento e status efetivo na conta Meta.",
      whereToChange: "Gerenciador de Anúncios (consulta)",
      whatToPreserve: "Não concluir prejuízo quando não houve entrega.",
      reevaluationCondition: "Quando registrar pelo menos 500 impressões ou novas entregas.",
      missingEvidence: ["Entregas no recorte"],
      observedValues: observed,
      requiredConversionPct: null,
      requiredConversionExplanation: null,
    };
  }

  // 2. Falha comercial (Hotmart erro 401 ou amostra grande sem fonte de vendas)
  const smallTrafficSample =
    p.impressions < p.refs.minImpressionsForClick && p.visits < p.refs.minVisitsForPage;

  if (
    !p.commercialIntegrationHealthy &&
    p.attributionView !== "meta_pixel" &&
    (p.hotmartApiError || baseLimitReached || !smallTrafficSample)
  ) {
    if (baseLimitReached && p.roundLimit !== null) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_limit_without_sales_data",
        situation: "Limite atingido • verificar dados",
        situationTone: "negative",
        preliminaryNote: "Fonte de vendas indisponível",
        priorityDomain: "dados",
        confidence: "baixa",
        confidenceReason: `Gasto acumulado (${fmtBrl(p.effectiveSpendForLimit)}) atingiu o teto de ${fmtBrl(p.roundLimit)}, porém a integração de vendas não confirmou retorno.`,
        recommendPause: !p.isPaused,
        headline: "Teto financeiro atingido sem fonte comercial íntegra",
        explanation:
          "Mesmo sem conseguir confirmar vendas pela integração Hotmart, o gasto acumulado atingiu o limite definido. Proteja o capital e corrija o webhook/API antes de gastar mais.",
        nextAction: "Revisar integração Hotmart e proteger o saldo do teste.",
        whereToChange: "Integrações → Fonte de Vendas (Hotmart)",
        whatToPreserve: "Entrega de mídia já sincronizada e histórico do criativo.",
        reevaluationCondition: "Após validar webhook ou API Hotmart.",
        missingEvidence: ["Confirmação de vendas na Hotmart"],
        observedValues: observed,
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_integration_error",
      situation: "Verificar dados",
      situationTone: "warning",
      preliminaryNote: "Sem fonte de vendas",
      priorityDomain: "dados",
      confidence: "baixa",
      confidenceReason: "Não é possível confirmar ausência de vendas enquanto a fonte Hotmart estiver indisponível.",
      recommendPause: false,
      headline: p.hotmartApiError
        ? "Falha de autenticação Hotmart impede confirmar vendas"
        : "Compras ainda não disponíveis neste recorte",
      explanation:
        "As métricas de mídia (gasto, CPM, CTR e visitas) são válidas, mas não é possível declarar lucro ou prejuízo sem uma integração comercial íntegra.",
      nextAction: "Confira o webhook/API Hotmart em Integrações ou analise custo de tráfego enquanto a coleta não fecha.",
      whereToChange: "Integrações → Hotmart",
      whatToPreserve: "Não pausar anúncio por suposto zero vendas quando a fonte falhou.",
      reevaluationCondition: "Assim que o recebimento de pedidos estiver confirmado.",
      missingEvidence: ["Retorno íntegro da Hotmart"],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 3. Compras dentro da meta e contribuição positiva -> preservar mesmo com CPM alto!
  const positiveProfit = p.contributionResult !== null && p.contributionResult > 0;
  const withinCpaTarget =
    p.cpaTarget === null || (p.observedCpa !== null && p.observedCpa <= p.cpaTarget);
  const confirmedSales = p.reportedPurchases ?? p.linkedMainOrders;

  if (confirmedSales > 0 && positiveProfit && withinCpaTarget) {
    const isMatureWinner =
      confirmedSales >= p.refs.minOrdersForWinner &&
      p.saleDaysCount >= p.refs.minSaleDaysForWinner;
    const situation = isMatureWinner
      ? "Vencedor"
      : confirmedSales >= 3
        ? "Rentável"
        : "Promissor";

    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: isMatureWinner ? "v2_winner" : "v2_profitable",
      situation,
      situationTone: "positive",
      preliminaryNote:
        confirmedSales < 3
          ? `${confirmedSales} venda(s) · validar consistência`
          : null,
      priorityDomain: "financeiro",
      confidence: isMatureWinner ? "alta" : confirmedSales >= 3 ? "media" : "baixa",
      confidenceReason: isMatureWinner
        ? `${confirmedSales} vendas confirmadas distribuídas em ${p.saleDaysCount} dias com margem positiva.`
        : `Resultado positivo com ${confirmedSales} venda(s) atribuída(s).`,
      recommendPause: false,
      headline: `${p.adName} gera lucro com CPA de ${fmtBrl(p.observedCpa ?? 0)}`,
      explanation:
        p.cpm !== null && p.cpm > p.refs.cpmHigh
          ? `Mesmo com CPM elevado (${fmtBrl(p.cpm)}), o anúncio entrega CPA dentro da meta e deve ser preservado.`
          : `O CPA observado está saudável diante do retorno líquido obtido no recorte.`,
      nextAction: isMatureWinner
        ? "Manter ativo e avaliar incremento gradual (+15% a +20%) monitorando o CPA."
        : "Preservar anúncio ativo para confirmar consistência nos próximos dias.",
      whereToChange: "Manter estrutura atual do anúncio",
      whatToPreserve: "Não pausar por CPM alto enquanto o CPA e a margem estiverem saudáveis.",
      reevaluationCondition: "Ao alcançar 10 vendas vinculadas em 3 ou mais dias.",
      missingEvidence: isMatureWinner
        ? []
        : [`Faltam ${Math.max(0, p.refs.minOrdersForWinner - confirmedSales)} venda(s) para selo Vencedor`],
      observedValues: [
        ...observed,
        `Compras: ${confirmedSales}`,
        `CPA: ${p.observedCpa !== null ? fmtBrl(p.observedCpa) : "—"}`,
      ],
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 4. Teto / Limite do teste atingido
  if (baseLimitReached && p.roundLimit !== null) {
    const sampleSmall =
      p.visits < p.refs.minVisitsForPage ||
      p.impressions < p.refs.minImpressionsForClick ||
      (p.unattributedSalesCount > 0 && p.attributionView === "exact_utm");

    if (confirmedSales === 0 && sampleSmall) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_ceiling_inconclusive",
        situation: "Encerrar rodada e revisar • inconclusivo",
        situationTone: "warning",
        preliminaryNote: "Teto atingido com pouca amostra",
        priorityDomain: "financeiro",
        confidence: "baixa",
        confidenceReason: `Gasto acumulado (${fmtBrl(p.effectiveSpendForLimit)}) atingiu o limite (${fmtBrl(p.roundLimit)}), mas só há ${p.visits} visita(s) e ${p.impressions} impressões.`,
        recommendPause: false,
        headline: "Teto financeiro atingido — rodada inconclusiva por amostra pequena",
        explanation:
          "O limite de gasto planejado para o teste foi alcançado sem base estatística suficiente para chamar a peça de perdedora.",
        nextAction: "Encerrar a rodada atual, revisar o custo por clique/visita e decidir antes de investir mais.",
        whereToChange: "Testes e limites / Gerenciador de Anúncios",
        whatToPreserve: "Não rotular o criativo como fracasso definitivo apenas pelo teto financeiro.",
        reevaluationCondition: "Se houver abertura de nova rodada com nova verba ou ajuste de gancho.",
        missingEvidence: [
          p.unattributedSalesCount > 0
            ? `${p.unattributedSalesCount} venda(s) no período estão sem anúncio identificado`
            : `Faltam ${Math.max(0, p.refs.minVisitsForPage - p.visits)} visitas para avaliar a página`,
        ],
        observedValues: [
          `Acumulado no teste: ${fmtBrl(p.effectiveSpendForLimit)} / ${fmtBrl(p.roundLimit)}`,
          ...observed,
        ],
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }

    if (confirmedSales === 0) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_ceiling_reached",
        situation: p.isPaused ? "Limite atingido • pausado" : "Limite atingido",
        situationTone: "negative",
        preliminaryNote: null,
        priorityDomain:
          p.costPerVisit !== null && p.costPerVisit > p.refs.costPerVisitHigh
            ? "trafego"
            : p.icMeasured && (p.checkouts ?? 0) === 0
              ? "pagina"
              : "financeiro",
        confidence: p.visits >= p.refs.minVisitsForPage ? "media" : "baixa",
        confidenceReason: `Acumulado de ${fmtBrl(p.effectiveSpendForLimit)} atingiu o limite planejado de ${fmtBrl(p.roundLimit)} com 0 compras vinculadas.`,
        recommendPause: !p.isPaused,
        headline: p.isPaused
          ? "Limite de teste atingido (anúncio já está pausado)"
          : "Limite de teste atingido sem vendas confirmadas",
        explanation:
          p.isPaused
            ? `O anúncio já foi pausado e manteve seu histórico acumulado (${fmtBrl(p.effectiveSpendForLimit)}).`
            : `O investimento acumulado (${fmtBrl(p.effectiveSpendForLimit)}) alcançou o teto do anúncio sem vendas vinculadas.`,
        nextAction: p.isPaused
          ? "Acompanhe eventuais compras tardias dentro da janela e registre o aprendizado no Histórico."
          : "Considere encerrar a rodada/pausar no Meta Ads e testar outro criativo ou gancho.",
        whereToChange: "Gerenciador de Anúncios (decisão manual)",
        whatToPreserve: "Mantenha histórico do anúncio intacto no comparativo.",
        reevaluationCondition: "Aguardar janela de atribuição caso haja cliques muito recentes ou Pix pendente.",
        missingEvidence: p.linkedPendingPixCount > 0 ? [`${p.linkedPendingPixCount} Pix pendente(s)`] : [],
        observedValues: [
          `Acumulado: ${fmtBrl(p.effectiveSpendForLimit)} / ${fmtBrl(p.roundLimit)}`,
          ...observed,
        ],
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }
  }

  // 5. Proteção contra venda comercial sem UTM mascarando 0 vendas atribuídas
  if (
    confirmedSales === 0 &&
    p.unattributedSalesCount > 0 &&
    p.attributionView === "exact_utm" &&
    p.spend > 0
  ) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_unattributed_guard",
      situation: "Verificar dados",
      situationTone: "warning",
      preliminaryNote: `${p.unattributedSalesCount} venda(s) sem vínculo`,
      priorityDomain: "dados",
      confidence: "baixa",
      confidenceReason: `Há ${p.unattributedSalesCount} venda(s) no mesmo produto/período sem anúncio identificado por UTM.`,
      recommendPause: false,
      headline: "Não é seguro concluir zero vendas — há pedido(s) sem anúncio identificado",
      explanation:
        `Existem ${p.unattributedSalesCount} venda(s) reais registradas na Hotmart sem UTMs completas. Elas não são rateadas neste anúncio, mas impedem pausar às cegas.`,
      nextAction: "Revise os parâmetros de URL nos anúncios no Meta e confira o script UTM antes de pausar criativos.",
      whereToChange: "Integrações → Passo 6/7 e Gerenciador de Anúncios",
      whatToPreserve: "Não pausar anúncio baseado apenas em zero vendas atribuídas enquanto houver pedidos sem vínculo.",
      reevaluationCondition: "Após garantir UTMs completas nos próximos cliques e pedidos.",
      missingEvidence: [`${p.unattributedSalesCount} pedido(s) sem UTM exata`],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 6. Triagem preliminar com pouca amostra (< 50 visitas & < 500 impressões)
  const smallSample =
    confirmedSales === 0 &&
    p.impressions < p.refs.minImpressionsForClick &&
    p.visits < p.refs.minVisitsForPage;

  if (smallSample) {
    if (p.visits < p.refs.minVisitsForPreliminaryCost) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_preliminary_testing",
        situation: "Em teste",
        situationTone: "lilac",
        preliminaryNote: `${p.visits} visita(s) · amostra baixa`,
        priorityDomain: "criativo",
        confidence: "baixa",
        confidenceReason: `Apenas ${p.impressions} impressões e ${p.visits} visita(s) — abaixo do mínimo para avaliar clique ou página.`,
        recommendPause: false,
        headline: `${p.adName} está no início da veiculação (ainda sem base)`,
        explanation:
          "Com menos de 3 visitas na página e poucas impressões, variações grandes de CTR, CPC ou custo por visita são normais.",
        nextAction: `Aguarde acumular ao menos ${p.refs.minVisitsForPreliminaryCost} visitas para leitura preliminar de custo ou ${p.refs.minImpressionsForClick} impressões.`,
        whereToChange: "Nenhuma alteração recomendada por enquanto",
        whatToPreserve: "Não julgar nem pausar peça com apenas 1 ou 2 visitas.",
        reevaluationCondition: `Ao atingir ${Math.max(3, p.refs.minVisitsForPreliminaryCost)} visitas ou o teto de gasto.`,
        missingEvidence: [
          `Faltam ${Math.max(0, p.refs.minImpressionsForClick - p.impressions)} impressões`,
          `Faltam ${Math.max(0, p.refs.minVisitsForPage - p.visits)} visitas para avaliar a página`,
        ],
        observedValues: observed,
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }

    if (p.costPerVisit !== null && p.costPerVisit > p.refs.costPerVisitHigh) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_preliminary_expensive_traffic",
        situation: "Tráfego caro",
        situationTone: "warning",
        preliminaryNote: `preliminar · ${p.visits} visitas (${p.impressions} imp.)`,
        priorityDomain: "trafego",
        confidence: "baixa",
        confidenceReason: `Já há ${p.visits} visitas com custo de ${fmtBrl(p.costPerVisit)}/visita (acima da referência de ${fmtBrl(p.refs.costPerVisitHigh)}), porém a amostra ainda é inicial (< ${p.refs.minImpressionsForClick} impressões).`,
        recommendPause: false,
        headline: `Custo por visita inicial alto (${fmtBrl(p.costPerVisit)})`,
        explanation:
          p.cpm !== null && p.cpm > p.refs.cpmHigh
            ? `Mesmo com CTR de link em ${p.ctrLink !== null ? fmtPct(p.ctrLink) : "—"}, o CPM de ${fmtBrl(p.cpm)} está pressionando o custo por visita.`
            : `O custo por clique/visita está acima da referência inicial de ${fmtBrl(p.refs.costPerVisitHigh)}, exigindo atenção no leilão e no clique.`,
        nextAction:
          p.requiredConversionExplanation ??
          "Acompanhe até completar o limite inicial do teste; se o custo por visita permanecer alto sem checkouts, revise abertura do anúncio ou público.",
        whereToChange: "Gancho inicial (0–3s) e acompanhamento até o teto",
        whatToPreserve: "Não condenar a peça antes da amostra mínima ou do teto de teste.",
        reevaluationCondition: `Reavaliar após ${Math.max(10, p.refs.minVisitsForPage)} visitas ou ao atingir o limite de gasto.`,
        missingEvidence: [
          `Faltam ${Math.max(0, p.refs.minImpressionsForClick - p.impressions)} impressões para estabilizar CTR`,
          !p.icMeasured ? "Medição de início de checkout não confirmada" : "Sem volume suficiente de checkouts",
        ],
        observedValues: [
          ...observed,
          `Custo/visita: ${fmtBrl(p.costPerVisit)}`,
        ],
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }

    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_preliminary_inconclusive",
      situation: "Ainda não dá para concluir",
      situationTone: "lilac",
      preliminaryNote: `${p.visits} visitas · em observação`,
      priorityDomain: "trafego",
      confidence: "baixa",
      confidenceReason: `Amostra ainda abaixo de ${p.refs.minImpressionsForClick} impressões e ${p.refs.minVisitsForPage} visitas.`,
      recommendPause: false,
      headline: "Ainda não dá para concluir com segurança",
      explanation:
        "Os sinais atuais são iniciais e dentro da variação esperada para poucos cliques.",
      nextAction: "Mantenha em observação dentro do limite financeiro configurado.",
      whereToChange: "Manter em acompanhamento",
      whatToPreserve: "Limites financeiros do teste.",
      reevaluationCondition: `Ao atingir ${p.refs.minVisitsForPage} visitas ou o limite de gasto.`,
      missingEvidence: [`Faltam ${Math.max(0, p.refs.minVisitsForPage - p.visits)} visitas`],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7. Etapas com amostra madura (0 vendas ou CPA acima da meta)
  // 7a. Página -> Checkout (50+ visitas)
  if (p.visits >= p.refs.minVisitsForPage) {
    if (!p.icMeasured) {
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_ic_not_measured",
        situation: "Verificar dados",
        situationTone: "warning",
        preliminaryNote: "Checkout não medido",
        priorityDomain: "pagina",
        confidence: "baixa",
        confidenceReason: `Há ${p.visits} visitas válidas, mas o evento de início de checkout não foi medido nesta fonte.`,
        recommendPause: false,
        headline: "Não sabemos quantas pessoas abriram o checkout",
        explanation:
          `Com ${p.visits} visitas na página, o evento de início de checkout não está medido. Sem essa leitura, não é possível afirmar se o bloqueio está na página ou no pagamento.`,
        nextAction: "Confirme se o pixel/regra de InitiateCheckout está ativo no botão de compra antes de alterar a oferta.",
        whereToChange: "Integrações → Pixel (botão de compra)",
        whatToPreserve: "Não trocar preço/oferta da página sem confirmar a medição do botão.",
        reevaluationCondition: "Após ativar a medição e acumular 20 cliques no checkout.",
        missingEvidence: ["Evento InitiateCheckout não medido"],
        observedValues: observed,
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }

    if (p.checkouts === 0 || (p.pageToIcRate !== null && p.pageToIcRate < p.refs.pageToIcLow)) {
      const zeroIc = p.checkouts === 0;
      return {
        engineVersion: ENGINE_V2_VERSION,
        ruleId: "v2_page_to_ic_bottleneck",
        situation: "Revisar página",
        situationTone: "negative",
        preliminaryNote: null,
        priorityDomain: "pagina",
        confidence: "alta",
        confidenceReason: zeroIc
          ? `0 de ${p.visits} visitas avançaram para o checkout (0,00%, abaixo de ${p.refs.pageToIcLow}%).`
          : `Apenas ${p.checkouts} de ${p.visits} visitas iniciaram checkout (${fmtPct(p.pageToIcRate ?? 0)}).`,
        recommendPause:
          !p.isPaused &&
          p.cpaBreakEven !== null &&
          p.observedCpa !== null &&
          p.observedCpa > p.cpaBreakEven,
        headline: zeroIc
          ? `Nenhuma das ${p.visits} visitas iniciou o checkout (0%)`
          : `Poucas visitas avançam para o checkout (${fmtPct(p.pageToIcRate ?? 0)})`,
        explanation: zeroIc
          ? "As pessoas chegam à página, mas 0 iniciaram checkout. Primeiro verifique se os botões e o evento de checkout estão disparando; depois revise a promessa da dobra inicial e visibilidade dos planos."
          : `A taxa da página para o checkout (${fmtPct(p.pageToIcRate ?? 0)}) ficou abaixo da referência de ${p.refs.pageToIcLow}%.`,
        nextAction: zeroIc
          ? "Verifique medição e clique nos botões da página primeiro; confirmando que funcionam, alinhe headline e CTA."
          : "Teste tornar a proposta e os botões de plano mais claros logo na primeira dobra.",
        whereToChange: "Botões de compra / Primeira dobra da página de vendas",
        whatToPreserve: "Anúncio está levando gente à página — não mude o criativo antes de checar a página.",
        reevaluationCondition: "Após validar o clique no botão e somar mais 30–50 visitas.",
        missingEvidence: zeroIc ? ["Confirmação de que o botão/evento dispara ao clicar"] : [],
        observedValues: [
          ...observed,
          `ICs: ${p.checkouts}`,
          `Página → IC: ${fmtPct(p.pageToIcRate ?? 0)}`,
        ],
        requiredConversionPct: p.requiredConversionPct,
        requiredConversionExplanation: p.requiredConversionExplanation,
      };
    }
  }

  // 7b. Desgaste temporal (somente quando há série de >= 4 dias com piora simultânea)
  if (p.isWearout) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_creative_wearout",
      situation: "Possível desgaste",
      situationTone: "warning",
      preliminaryNote: null,
      priorityDomain: "criativo",
      confidence: "media",
      confidenceReason: "Frequência subiu, CTR caiu e o custo por resultado piorou entre metades iguais do período.",
      recommendPause: false,
      headline: "Sinais de desgaste recente no criativo",
      explanation:
        "Comparando os dias iniciais e recentes, a frequência aumentou enquanto o CTR caiu e o custo subiu. Confira também se houve troca de orçamento, público ou página.",
      nextAction: "Prepare uma variação de abertura ou formato para renovar a entrega sem corte brusco.",
      whereToChange: "Novo anúncio no mesmo conjunto (sem apagar histórico)",
      whatToPreserve: "Conjunto e página caso outras peças ainda convertam.",
      reevaluationCondition: "Comparar novos 3 dias com entrega.",
      missingEvidence: [],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7c. Checkout -> Compra
  if (
    p.icMeasured &&
    p.checkouts !== null &&
    p.checkouts >= p.refs.minCheckoutsForClosing &&
    p.reportedPurchases !== null &&
    (p.reportedPurchases === 0 ||
      (p.checkouts > 0 && (p.reportedPurchases / p.checkouts) * 100 < p.refs.icToPurchaseLow))
  ) {
    const icConv = roundHalfUp((p.reportedPurchases / p.checkouts) * 100, 2);
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_checkout_closing",
      situation: "Revisar checkout",
      situationTone: "negative",
      preliminaryNote: null,
      priorityDomain: "checkout",
      confidence: "alta",
      confidenceReason: `${p.reportedPurchases} compras aprovadas em ${p.checkouts} checkouts (${fmtPct(icConv)}).`,
      recommendPause: false,
      headline: "Visitantes iniciam o checkout, mas poucos concluem o pagamento",
      explanation:
        p.linkedPendingPixCount > 0
          ? `Fechamento de ${fmtPct(icConv)} com ${p.linkedPendingPixCount} Pix pendente(s) (${fmtBrl(p.linkedPendingPixValue)} não contabilizados como venda aprovada).`
          : `Conversão de checkout (${fmtPct(icConv)}) abaixo da referência (${p.refs.icToPurchaseLow}%). Confira se IC mede apenas clique no botão ou carregamento do checkout.`,
      nextAction: "Audite o carregamento do checkout, formas de pagamento, duplicação de evento e recuperação de Pix.",
      whereToChange: "Checkout Hotmart / fluxo de pagamento",
      whatToPreserve: "Anúncio e página estão gerando intenção de compra.",
      reevaluationCondition: "Após 20 novos inícios de checkout.",
      missingEvidence: [],
      observedValues: [
        ...observed,
        `ICs: ${p.checkouts}`,
        `Compras: ${p.reportedPurchases}`,
      ],
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7d. Chegada no site (Connect Rate)
  if (
    clicksForArrival >= p.refs.minClicksForArrival &&
    p.connectRate !== null &&
    p.connectRate < p.refs.connectRateLow
  ) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_low_arrival",
      situation: "Chegada baixa",
      situationTone: "warning",
      preliminaryNote: null,
      priorityDomain: "trafego",
      confidence: "media",
      confidenceReason: `${p.visits} visitas em ${clicksForArrival} cliques (${fmtPct(p.connectRate)} < ${p.refs.connectRateLow}%).`,
      recommendPause: false,
      headline: `Parte dos cliques não espera a página carregar (${fmtPct(p.connectRate)} de chegada)`,
      explanation:
        "Há perda entre o clique no anúncio e o carregamento da página de destino. Confira velocidade mobile, redirecionamentos e scripts antes de mudar o texto da página.",
      nextAction: "Meça o carregamento em 4G no celular e confirme se o PageView dispara no topo do HTML.",
      whereToChange: "Velocidade/scripts da página de vendas",
      whatToPreserve: "Não mexer na copy da oferta antes de resolver a perda técnica na chegada.",
      reevaluationCondition: "Após 30 novos cliques com página otimizada.",
      missingEvidence: [],
      observedValues: [...observed, `Chegada: ${fmtPct(p.connectRate)}`],
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7e. Criativo / Hook / CTR (500+ impressões)
  const lowCtr = p.ctrLink !== null && p.ctrLink < p.refs.ctrLinkLow;
  const lowHook =
    p.creativeFormat === "video" &&
    p.hookRate !== null &&
    p.hookRate < p.refs.hookRateLow;
  if (p.impressions >= p.refs.minImpressionsForClick && (lowCtr || lowHook)) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_creative_attention",
      situation: "Revisar criativo",
      situationTone: "warning",
      preliminaryNote: null,
      priorityDomain: "criativo",
      confidence: "media",
      confidenceReason: lowHook
        ? `Hook de 3s em ${fmtPct(p.hookRate ?? 0)} (< ${p.refs.hookRateLow}%) com ${p.impressions} impressões.`
        : `CTR de link em ${fmtPct(p.ctrLink ?? 0)} (< ${p.refs.ctrLinkLow}%) com ${p.impressions} impressões.`,
      recommendPause: false,
      headline: lowHook
        ? "Os primeiros 3 segundos prendem pouca atenção"
        : "Poucos cliques no anúncio em relação às exibições",
      explanation: lowHook
        ? "A taxa de visualização de 3s está abaixo da referência; se quem passa dos 3s assiste bem, teste apenas uma nova abertura."
        : "O anúncio aparece no feed, mas gera poucos cliques para a página.",
      nextAction: lowHook
        ? "Criar 2–3 variações dos 3 segundos iniciais mantendo o restante do vídeo."
        : "Testar nova chamada/headline com promessa mais direta para o comprador.",
      whereToChange: "Gancho (0–3s) ou chamada visual do anúncio",
      whatToPreserve: "Não culpar a página quando pouca gente clica para entrar.",
      reevaluationCondition: "Ao alcançar 500 impressões na nova variação.",
      missingEvidence: [],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7f. Custo de tráfego com amostra >= 50 visitas
  if (p.visits >= p.refs.minVisitsForPage && p.costPerVisit !== null && p.costPerVisit > p.refs.costPerVisitHigh) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_expensive_traffic",
      situation: "Tráfego caro",
      situationTone: "warning",
      preliminaryNote: null,
      priorityDomain: "trafego",
      confidence: "media",
      confidenceReason: `Custo por visita de ${fmtBrl(p.costPerVisit)} com ${p.visits} visitas (referência até ${fmtBrl(p.refs.costPerVisitHigh)}).`,
      recommendPause: Boolean(
        !p.isPaused &&
          p.cpaBreakEven !== null &&
          p.observedCpa !== null &&
          p.observedCpa > p.cpaBreakEven,
      ),
      headline: `Custo por visita elevado (${fmtBrl(p.costPerVisit)}) exige conversão alta da página`,
      explanation:
        p.requiredConversionExplanation ??
        `Cada visita custa ${fmtBrl(p.costPerVisit)}. Sem conversão elevada na página, o CPA tende a passar da meta.`,
      nextAction: "Compare o CTR e o gancho com outras peças e acompanhe se há intenção suficiente até o checkout.",
      whereToChange: "Criativo / segmentação do conjunto",
      whatToPreserve: "Só pausar automaticamente se o teto de perda ou break-even for superado.",
      reevaluationCondition: "Após 20 checkouts ou encerramento da janela de teste.",
      missingEvidence: [],
      observedValues: [...observed, `Custo/visita: ${fmtBrl(p.costPerVisit)}`],
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 7g. Prejuízo confirmado acima do equilíbrio
  if (
    p.cpaBreakEven !== null &&
    p.observedCpa !== null &&
    p.observedCpa > p.cpaBreakEven &&
    p.visits >= p.refs.minVisitsForPage
  ) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_above_breakeven",
      situation: p.isPaused ? "Acima do equilíbrio • pausado" : "Pausar anúncio",
      situationTone: "negative",
      preliminaryNote: null,
      priorityDomain: "financeiro",
      confidence: "alta",
      confidenceReason: `CPA observado (${fmtBrl(p.observedCpa)}) acima do ponto de equilíbrio (${fmtBrl(p.cpaBreakEven)}).`,
      recommendPause: !p.isPaused,
      headline: p.isPaused
        ? "Anúncio pausado após superar CPA de equilíbrio"
        : "CPA acima do ponto de equilíbrio financeiro",
      explanation: `Cada compra custou ${fmtBrl(p.observedCpa)} contra equilíbrio de ${fmtBrl(p.cpaBreakEven)}, gerando resultado negativo no recorte.`,
      nextAction: "Avalie pausar apenas este anúncio deficitário mantendo eventuais peças rentáveis do conjunto.",
      whereToChange: "Gerenciador de Anúncios (somente este anúncio)",
      whatToPreserve: "Demais anúncios rentáveis no mesmo conjunto.",
      reevaluationCondition: "Encerrada esta versão; registrar aprendizado antes de subir variação.",
      missingEvidence: [],
      observedValues: [...observed, `CPA: ${fmtBrl(p.observedCpa)}`, `Equilíbrio: ${fmtBrl(p.cpaBreakEven)}`],
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  // 8. Pausado mantendo histórico vs Inconclusivo (NUNCA retornar "equilibrado" sem venda!)
  if (p.isPaused) {
    return {
      engineVersion: ENGINE_V2_VERSION,
      ruleId: "v2_paused_history",
      situation: "Pausado",
      situationTone: "neutral",
      preliminaryNote:
        p.deliveryDaysCount > 0 ? "Preserva histórico de entrega" : null,
      priorityDomain: "financeiro",
      confidence: "baixa",
      confidenceReason: "Anúncio está pausado no Meta Ads e ainda sem volume conclusivo no recorte.",
      recommendPause: false,
      headline: `Pausado${p.pausedAt ? ` em ${p.pausedAt.slice(0, 10)}` : ""} — histórico preservado`,
      explanation:
        "Todos os gastos, cliques e vendas anteriores à pausa continuam preservados; se a entrega foi recente, aguarde janela para compras tardias.",
      nextAction: "Avaliar resultado antes de decidir reteste ou substituição.",
      whereToChange: "Histórico / Testes",
      whatToPreserve: "Não concluir fracasso definitivo com amostra pequena só porque foi pausado.",
      reevaluationCondition: "Somente se for reativado em nova rodada.",
      missingEvidence: confirmedSales === 0 ? ["Sem compras vinculadas suficientes"] : [],
      observedValues: observed,
      requiredConversionPct: p.requiredConversionPct,
      requiredConversionExplanation: p.requiredConversionExplanation,
    };
  }

  return {
    engineVersion: ENGINE_V2_VERSION,
    ruleId: "v2_inconclusive_default",
    situation: "Ainda não dá para concluir",
    situationTone: "lilac",
    preliminaryNote: p.cpaTarget === null ? "Sem meta definida" : null,
    priorityDomain: p.cpaTarget === null ? "financeiro" : "pagina",
    confidence: "baixa",
    confidenceReason: "Ainda não há evidência suficiente de lucro, prejuízo ou gargalo isolado confirmado.",
    recommendPause: false,
    headline: "Ainda não dá para concluir com os dados atuais",
    explanation:
      p.cpaTarget === null
        ? "Defina uma meta de custo por compra para calcular quanto sua página precisa converter e orientar decisões."
        : "Continue monitorando o avanço de visitas, inícios de checkout e vendas dentro do teto do teste.",
    nextAction:
      p.cpaTarget === null
        ? "Clique em 'Definir meta de custo por compra' em Testes e limites."
        : "Acompanhe até consolidar ao menos 20 inícios de checkout ou 3–10 vendas.",
    whereToChange: p.cpaTarget === null ? "Testes e limites → Meta e custos" : "Monitoramento contínuo",
    whatToPreserve: "Entrega ativa até atingir amostra mínima.",
    reevaluationCondition: "Quando houver meta definida e volume mínimo por etapa.",
    missingEvidence:
      p.cpaTarget === null ? ["Meta de custo por compra (CPA alvo)"] : ["Volume de checkouts/compras"],
    observedValues: observed,
    requiredConversionPct: p.requiredConversionPct,
    requiredConversionExplanation: p.requiredConversionExplanation,
  };
}

function buildHeaderExplainabilities(p: {
  adName: string;
  spend: number;
  impressions: number;
  linkClicks: number;
  visits: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  costPerVisit: number | null;
  refs: V2TriageReferences;
}): Record<"cpm" | "ctr" | "cpc" | "costPerVisit", MetricExplainability> {
  const spendDisp = fmtBrl(p.spend);
  const cpmDisp = p.cpm !== null ? fmtBrl(p.cpm) : "—";
  const ctrDisp = p.ctrLink !== null ? fmtPct(p.ctrLink) : "—";
  const cpcDisp = p.cpcLink !== null ? fmtBrl(p.cpcLink) : "—";
  const cpvDisp = p.costPerVisit !== null ? fmtBrl(p.costPerVisit) : "—";

  return {
    cpm: {
      key: "cpm",
      label: "CPM (Custo por 1.000 impressões)",
      formattedValue: cpmDisp,
      simpleDefinition: "Quanto o leilão do Meta cobrou para mostrar seu anúncio mil vezes.",
      filledFormula:
        p.impressions > 0
          ? `Você gastou ${spendDisp} para aparecer ${p.impressions} vezes. Na mesma proporção, mil exibições custariam ${cpmDisp}. Esse é o CPM. Seu gasto efetivo foi ${spendDisp}.`
          : "Ainda não há impressões suficientes para calcular.",
      referenceText: `Referência editável: até ${fmtBrl(p.refs.cpmHigh)}`,
      editableFieldLabel: "Referência de CPM",
      limitation: "Impressões podem incluir repetições para a mesma pessoa. CPM alto sozinho nunca condena um criativo lucrativo.",
      suggestedAction: "Use o CPM junto do CTR e do custo por visita — nunca pause apenas por CPM.",
    },
    ctr: {
      key: "ctr",
      label: "CTR de link",
      formattedValue: ctrDisp,
      simpleDefinition: "Percentual de vezes em que o anúncio apareceu e a pessoa clicou no link.",
      filledFormula:
        p.impressions > 0
          ? `${p.linkClicks} cliques no link divididos por ${p.impressions} impressões = ${ctrDisp}.`
          : "Sem impressões para calcular.",
      referenceText: `Referência editável: a partir de ${fmtPct(p.refs.ctrLinkLow)}`,
      editableFieldLabel: "Referência de CTR",
      limitation: "Cliques no link podem incluir quem clicou e desistiu antes da página abrir; abaixo de 500 impressões oscila bastante.",
      suggestedAction: "Se ficar abaixo de 1% após 500+ impressões, teste uma nova abertura ou headline.",
    },
    cpc: {
      key: "cpc",
      label: "CPC de link",
      formattedValue: cpcDisp,
      simpleDefinition: "Quanto você pagou em média por cada clique no link do anúncio.",
      filledFormula:
        p.linkClicks > 0
          ? `${spendDisp} gastos divididos por ${p.linkClicks} cliques no link = ${cpcDisp} por clique.`
          : "Ainda sem cliques no link (denominador zero).",
      referenceText: `Referência editável: até ${fmtBrl(p.refs.cpcLinkHigh)}`,
      editableFieldLabel: "Referência de CPC",
      limitation: "Cliques no link não garantem que a página carregou completamente.",
      suggestedAction: "Compare o CPC de link com o Custo por visita para ver se há perda no carregamento.",
    },
    costPerVisit: {
      key: "costPerVisit",
      label: "Custo por visita (visualização de destino)",
      formattedValue: cpvDisp,
      simpleDefinition: "Quanto custou cada carregamento completo da página de vendas (LPV), não visitantes únicos.",
      filledFormula:
        p.visits > 0
          ? `${spendDisp} gastos divididos por ${p.visits} visualizações da página de destino = ${cpvDisp} por visita.`
          : "Ainda sem visualizações de página confirmadas.",
      referenceText: `Referência editável: até ${fmtBrl(p.refs.costPerVisitHigh)}`,
      editableFieldLabel: "Referência de Custo por visita",
      limitation: "Uma mesma pessoa pode gerar mais de uma visualização da página de destino.",
      suggestedAction: "Multiplique a taxa necessária pelo preço líquido para saber se a página consegue pagar essa visita.",
    },
  };
}

function buildCreativeDetailSections(p: {
  adName: string;
  creativeFormat: CreativeFormat;
  spend: number;
  impressions: number;
  linkClicks: number;
  outboundClicks: number | null;
  visits: number;
  cpm: number | null;
  ctrLink: number | null;
  cpcLink: number | null;
  costPerVisit: number | null;
  connectRate: number | null;
  connectRateIsApprox: boolean;
  icMeasured: boolean;
  checkouts: number | null;
  pageToIcRate: number | null;
  costPerIc: number | null;
  hookRate: number | null;
  holdRate15s: number | null;
  shortVideoCompletionRate: number | null;
  isShortVideo: boolean;
  reportedPurchases: number | null;
  linkedMainOrders: number;
  linkedItemsSold: number;
  linkedPendingPixCount: number;
  linkedPendingPixValue: number;
  linkedRefundsCount: number;
  checkoutConversionRate: number | null;
  grossRevenue: number;
  netRevenue: number | null;
  observedCpa: number | null;
  grossRoas: number | null;
  netRoas: number | null;
  ticketNet: number | null;
  contributionResult: number | null;
  isPartialCost: boolean;
  economics: ProductFinancialEconomics;
  effectiveCpaTarget: number | null;
  unattributedSalesCount: number;
  telemetryAvailable: boolean;
  decision: CreativeDecisionV2;
  refs: V2TriageReferences;
}): CreativeDetailAccordionSection[] {
  const focusSectionId: CreativeDetailAccordionSection["id"] =
    p.decision.priorityDomain === "dados"
      ? "pagina"
      : p.decision.priorityDomain;

  const exp = buildHeaderExplainabilities({
    adName: p.adName,
    spend: p.spend,
    impressions: p.impressions,
    linkClicks: p.linkClicks,
    visits: p.visits,
    cpm: p.cpm,
    ctrLink: p.ctrLink,
    cpcLink: p.cpcLink,
    costPerVisit: p.costPerVisit,
    refs: p.refs,
  });

  const isStatic = p.creativeFormat === "image" || p.creativeFormat === "carousel";
  const hookDisp = isStatic ? "Não se aplica" : p.hookRate !== null ? fmtPct(p.hookRate) : "—";
  const holdDisp = isStatic
    ? "Não se aplica"
    : p.isShortVideo
      ? p.shortVideoCompletionRate !== null
        ? `${fmtPct(p.shortVideoCompletionRate)} (conclusão vídeo curto)`
        : "Não se aplica (< 15s)"
      : p.holdRate15s !== null
        ? fmtPct(p.holdRate15s)
        : "—";

  const sec1Status: CreativeDetailAccordionSection["status"] =
    p.impressions < p.refs.minImpressionsForClick
      ? "preliminary"
      : (!isStatic && p.hookRate !== null && p.hookRate < p.refs.hookRateLow) ||
          (p.ctrLink !== null && p.ctrLink < p.refs.ctrLinkLow)
        ? "attention"
        : "ok";

  const sec1: CreativeDetailAccordionSection = {
    id: "criativo",
    order: 1,
    title: "1) Criativo — O anúncio prende a atenção?",
    question: "O anúncio prende a atenção?",
    status: sec1Status,
    statusLabel:
      sec1Status === "preliminary"
        ? "Amostra baixa"
        : sec1Status === "attention"
          ? "Atenção"
          : "Dentro da faixa",
    defaultExpanded: focusSectionId === "criativo",
    summaryText: `Hook: ${hookDisp} • CTR de link: ${p.ctrLink !== null ? fmtPct(p.ctrLink) : "—"}`,
    items: [
      {
        key: "hook",
        label: "Gancho (3 segundos / impressões)",
        value: hookDisp,
        note: isStatic ? "Imagem estática ou carrossel" : undefined,
        explain: {
          key: "hook",
          label: "Hook Rate (Retenção inicial 3s)",
          formattedValue: hookDisp,
          simpleDefinition: isStatic
            ? "Não se aplica a imagens estáticas ou carrosséis."
            : "Percentual de impressões que viram pelo menos os 3 primeiros segundos do vídeo.",
          filledFormula: isStatic
            ? "Formato estático: métrica exclusiva de vídeos."
            : p.hookRate !== null
              ? `Visualizações 3s ÷ ${p.impressions} impressões = ${hookDisp}.`
              : "Sem dados de reprodução de vídeo coletados — não acusar abertura sem o dado.",
          referenceText: `Referência editável: >= ${fmtPct(p.refs.hookRateLow)}`,
          limitation: "Para imagens é Não se aplica; sem métricas de vídeo da Meta o dado fica indisponível.",
          suggestedAction: "Com gancho fraco e boa retenção depois, regrave só os 3 segundos iniciais.",
        },
      },
      {
        key: "hold",
        label: p.isShortVideo ? "Conclusão de vídeo (< 15s)" : "Retenção até 15s aprox.",
        value: holdDisp,
        explain: {
          key: "hold",
          label: p.isShortVideo ? "Conclusão de vídeo curto" : "Retenção aproximada 15s (ThruPlay / 3s)",
          formattedValue: holdDisp,
          simpleDefinition: p.isShortVideo
            ? "Para vídeos com menos de 15s, medimos conclusão separadamente da retenção de 15s."
            : "Dos que ficaram nos 3 primeiros segundos, quantos assistiram até 15s.",
          filledFormula:
            isStatic
              ? "Não se aplica a imagem."
              : p.isShortVideo
                ? `Conclusão identificada: ${holdDisp}.`
                : `ThruPlay ÷ Views de 3s = ${holdDisp}.`,
          referenceText: `Referência editável: >= ${fmtPct(p.refs.holdRate15sLow)}`,
          limitation: "Comparar apenas vídeos com duração e posicionamento compatíveis.",
          suggestedAction: "Se o gancho é forte e a retenção cai, ajuste a transição entre promessa e demonstração.",
        },
      },
      {
        key: "ctr",
        label: "CTR de link",
        value: p.ctrLink !== null ? fmtPct(p.ctrLink) : "—",
        explain: exp.ctr,
      },
    ],
  };

  const sec2Status: CreativeDetailAccordionSection["status"] =
    p.visits < p.refs.minVisitsForPreliminaryCost
      ? "preliminary"
      : (p.costPerVisit !== null && p.costPerVisit > p.refs.costPerVisitHigh) ||
          (p.connectRate !== null && p.connectRate < p.refs.connectRateLow)
        ? "attention"
        : "ok";

  const sec2: CreativeDetailAccordionSection = {
    id: "trafego",
    order: 2,
    title: "2) Tráfego — Quanto custa trazer alguém?",
    question: "Quanto custa trazer alguém?",
    status: sec2Status,
    statusLabel:
      sec2Status === "preliminary"
        ? "Amostra baixa"
        : sec2Status === "attention"
          ? "Custo/chegada em atenção"
          : "Saudável",
    defaultExpanded: focusSectionId === "trafego",
    summaryText: `CPM: ${p.cpm !== null ? fmtBrl(p.cpm) : "—"} • Custo/visita: ${p.costPerVisit !== null ? fmtBrl(p.costPerVisit) : "—"}`,
    items: [
      { key: "cpm", label: "CPM", value: p.cpm !== null ? fmtBrl(p.cpm) : "—", explain: exp.cpm },
      { key: "cpc", label: "CPC de link", value: p.cpcLink !== null ? fmtBrl(p.cpcLink) : "—", explain: exp.cpc },
      { key: "cpv", label: "Custo por visita", value: p.costPerVisit !== null ? fmtBrl(p.costPerVisit) : "—", explain: exp.costPerVisit },
      {
        key: "connect",
        label: "Chegada na página",
        value: p.connectRate !== null ? fmtPct(p.connectRate) : "—",
        note: p.connectRateIsApprox ? "Aproximação por cliques no link (sem cliques de saída)" : undefined,
        explain: {
          key: "connect",
          label: "Chegada (Connect Rate)",
          formattedValue: p.connectRate !== null ? fmtPct(p.connectRate) : "—",
          simpleDefinition: "Percentual de cliques que efetivamente carregam a página de destino.",
          filledFormula:
            p.connectRate !== null
              ? `${p.visits} visualizações de destino ÷ ${p.outboundClicks ?? p.linkClicks} cliques${p.connectRateIsApprox ? " no link (aprox.)" : " de saída"} = ${fmtPct(p.connectRate)}.`
              : "Sem cliques suficientes no período.",
          referenceText: `Referência editável: >= ${fmtPct(p.refs.connectRateLow)}`,
          limitation: p.connectRateIsApprox
            ? "Meta sem cliques de saída neste recorte; usando cliques no link como aproximação explícita."
            : "Cliques repetidos e bloqueadores podem gerar diferença leve.",
          suggestedAction: "Abaixo de 60%, verifique link, velocidade no 4G e redirects antes de alterar copy.",
        },
      },
    ],
  };

  const sec3Status: CreativeDetailAccordionSection["status"] = !p.icMeasured
    ? "missing"
    : p.visits < p.refs.minVisitsForPage
      ? "preliminary"
      : p.checkouts === 0 || (p.pageToIcRate !== null && p.pageToIcRate < p.refs.pageToIcLow)
        ? "critical"
        : "ok";

  const sec3: CreativeDetailAccordionSection = {
    id: "pagina",
    order: 3,
    title: "3) Página — As visitas avançam para a compra?",
    question: "As visitas avançam para a compra?",
    status: sec3Status,
    statusLabel:
      sec3Status === "missing"
        ? "Evento não medido"
        : sec3Status === "critical"
          ? "Gargalo na página"
          : sec3Status === "preliminary"
            ? "Amostra baixa"
            : "Avançando bem",
    defaultExpanded: focusSectionId === "pagina",
    summaryText: !p.icMeasured
      ? `${p.visits} visitas • Início de checkout não medido`
      : `${p.visits} visitas → ${p.checkouts} checkout(s) (${p.pageToIcRate !== null ? fmtPct(p.pageToIcRate) : "—"})`,
    items: [
      {
        key: "visits",
        label: "Visitas (visualizações de destino)",
        value: String(p.visits),
        note: p.telemetryAvailable ? "Telemetria ativa" : "Não é possível avaliar a headline diretamente sem telemetria",
        explain: exp.costPerVisit,
      },
      {
        key: "ic",
        label: "Inícios de checkout (IC)",
        value: p.icMeasured && p.checkouts !== null ? String(p.checkouts) : "Evento não medido",
        note: !p.icMeasured
          ? "Não sabemos quantas pessoas abriram o checkout"
          : p.checkouts === 0 && p.visits > 0
            ? "Verificar medição e botões antes de alterar a oferta"
            : undefined,
        explain: {
          key: "ic",
          label: "Inícios de checkout (IC)",
          formattedValue: p.icMeasured && p.checkouts !== null ? String(p.checkouts) : "Evento não medido",
          simpleDefinition: "Quantidade de eventos de início de checkout registrados após o clique neste anúncio.",
          filledFormula: p.icMeasured
            ? `${p.checkouts ?? 0} inícios de checkout em ${p.visits} visitas.`
            : "Evento de início de checkout ausente ou desativado.",
          referenceText: `Passagem Página → Checkout ideal >= ${fmtPct(p.refs.pageToIcLow)}`,
          limitation: "Verifique sempre se IC mede clique no botão ou página do checkout carregada.",
          suggestedAction: p.icMeasured
            ? "Se IC for 0 em muitas visitas, teste os botões e verifique alinhamento da primeira dobra."
            : "Instale ou ative o disparo de InitiateCheckout nos botões de compra.",
        },
      },
      {
        key: "page_ic_rate",
        label: "Passagem Página → Checkout",
        value:
          !p.icMeasured
            ? "Evento não medido"
            : p.pageToIcRate !== null
              ? fmtPct(p.pageToIcRate)
              : "—",
        explain: {
          key: "page_ic_rate",
          label: "Taxa Página → Checkout",
          formattedValue: p.pageToIcRate !== null ? fmtPct(p.pageToIcRate) : "—",
          simpleDefinition: "Qual percentual das visitas na página avançou para o checkout.",
          filledFormula:
            p.icMeasured && p.visits > 0 && p.checkouts !== null
              ? `De ${p.visits} visitas, ${p.checkouts} chegaram ao checkout = ${fmtPct(p.pageToIcRate ?? 0)}.`
              : "Sem denominador ou evento não medido.",
          referenceText: `Referência editável: >= ${fmtPct(p.refs.pageToIcLow)}`,
          limitation: "Visitas não são pessoas únicas.",
          suggestedAction: "Compare quantos viram os preços antes de trocar a oferta.",
        },
      },
      {
        key: "cost_ic",
        label: "Custo por início de checkout",
        value: p.costPerIc !== null ? fmtBrl(p.costPerIc) : "—",
        explain: {
          key: "cost_ic",
          label: "Custo por início de checkout",
          formattedValue: p.costPerIc !== null ? fmtBrl(p.costPerIc) : "—",
          simpleDefinition: "Quanto foi gasto em mídia para gerar cada abertura de checkout.",
          filledFormula:
            p.checkouts && p.checkouts > 0
              ? `${fmtBrl(p.spend)} ÷ ${p.checkouts} checkouts = ${fmtBrl(p.costPerIc ?? 0)}.`
              : "Sem checkouts para calcular (denominador zero).",
          referenceText: "Custo sustentável = CPA alvo × conversão do checkout",
          limitation: "Sem checkout confirmado o valor fica em —.",
          suggestedAction: "Observe junto da conversão final para saber se o clique qualificado vale o custo.",
        },
      },
    ],
  };

  const sec4Status: CreativeDetailAccordionSection["status"] = !p.icMeasured
    ? "missing"
    : p.checkouts === 0 || p.checkouts === null
      ? "missing"
      : p.checkouts < p.refs.minCheckoutsForClosing
        ? "preliminary"
        : p.checkoutConversionRate !== null && p.checkoutConversionRate < p.refs.icToPurchaseLow
          ? "critical"
          : "ok";

  const sec4: CreativeDetailAccordionSection = {
    id: "checkout",
    order: 4,
    title: "4) Checkout — Quem começou conseguiu pagar?",
    question: "Quem começou conseguiu pagar?",
    status: sec4Status,
    statusLabel:
      !p.icMeasured
        ? "Evento não medido"
        : (p.checkouts ?? 0) === 0
          ? "Sem checkouts"
          : sec4Status === "critical"
            ? "Queda no pagamento"
            : sec4Status === "preliminary"
              ? "Amostra baixa"
              : "Consistente",
    defaultExpanded: focusSectionId === "checkout",
    summaryText: !p.icMeasured
      ? "Não sabemos quantas pessoas abriram o checkout"
      : (p.checkouts ?? 0) === 0
        ? "Sem inícios de checkout para avaliar"
        : `${p.reportedPurchases ?? "—"} compras / ${p.checkouts} IC(s) (${p.checkoutConversionRate !== null ? fmtPct(p.checkoutConversionRate) : "—"})`,
    items: [
      {
        key: "approved_orders",
        label: "Pedidos principais confirmados",
        value: p.reportedPurchases !== null ? String(p.reportedPurchases) : "—",
        note: p.linkedItemsSold > p.linkedMainOrders ? `1 pedido + ${p.linkedItemsSold - p.linkedMainOrders} adicional(is) = ${p.linkedItemsSold} itens` : undefined,
        explain: {
          key: "approved_orders",
          label: "Pedidos principais confirmados",
          formattedValue: p.reportedPurchases !== null ? String(p.reportedPurchases) : "—",
          simpleDefinition: "Pedidos únicos aprovados e vinculados a este anúncio (order bumps somam receita, nunca inflacionam nº de compras).",
          filledFormula:
            p.reportedPurchases !== null
              ? `${p.linkedMainOrders} pedido(s) principal(is) confirmado(s), totalizando ${p.linkedItemsSold} item(ns).`
              : "Fonte comercial indisponível — nunca exibimos zero falso.",
          referenceText: `Pelo menos ${p.refs.minOrdersForWinner} vendas em ${p.refs.minSaleDaysForWinner} dias para Vencedor`,
          limitation: p.unattributedSalesCount > 0 ? `Há ${p.unattributedSalesCount} venda(s) no período sem anúncio identificado.` : "Reembolsos e Pix pendentes ficam separados.",
          suggestedAction: "Conferir se todas as compras chegam com UTM ou sck/xcod do anúncio.",
        },
      },
      {
        key: "ic_conv",
        label: "Conversão Pedidos / Checkouts",
        value:
          !p.icMeasured
            ? "Evento não medido"
            : (p.checkouts ?? 0) === 0
              ? "—"
              : p.checkoutConversionRate !== null
                ? fmtPct(p.checkoutConversionRate)
                : "—",
        note: (p.checkouts ?? 0) === 0 && p.icMeasured ? "Sem inícios de checkout para avaliar" : undefined,
        explain: {
          key: "ic_conv",
          label: "Conversão do Checkout",
          formattedValue: p.checkoutConversionRate !== null ? fmtPct(p.checkoutConversionRate) : "—",
          simpleDefinition: "De quem iniciou checkout, quantos concluíram e pagaram.",
          filledFormula:
            p.checkouts && p.checkouts > 0 && p.reportedPurchases !== null
              ? `${p.reportedPurchases} compras ÷ ${p.checkouts} checkouts = ${fmtPct(p.checkoutConversionRate ?? 0)}.`
              : "Sem checkouts para calcular — denominador zero.",
          referenceText: `Referência editável: >= ${fmtPct(p.refs.icToPurchaseLow)}`,
          limitation: "Requer mesma base entre evento de abertura e plataforma de pagamento.",
          suggestedAction: "Confira pagamentos Pix/cartão e elimine eventos duplicados antes de mudar o checkout.",
        },
      },
      {
        key: "pending_pix",
        label: "Pix pendentes (separados)",
        value: `${p.linkedPendingPixCount} (${fmtBrl(p.linkedPendingPixValue)})`,
        note: "Não entram no faturamento realizado nem no ROAS",
        explain: {
          key: "pending_pix",
          label: "Pix gerados aguardando pagamento",
          formattedValue: `${p.linkedPendingPixCount} (${fmtBrl(p.linkedPendingPixValue)})`,
          simpleDefinition: "Intenções de Pix geradas ainda não compensadas.",
          filledFormula: `${p.linkedPendingPixCount} pedido(s) pendentes no total de ${fmtBrl(p.linkedPendingPixValue)}.`,
          referenceText: "Separado estritamente de vendas aprovadas",
          limitation: "Nem todo Pix gerado vira compra paga.",
          suggestedAction: "Se houver muitos Pix pendentes, ative recuperação rápida em 10–15 min.",
        },
      },
    ],
  };

  const sec5Status: CreativeDetailAccordionSection["status"] =
    p.contributionResult === null
      ? "missing"
      : p.contributionResult > 0
        ? "ok"
        : p.linkedMainOrders === 0
          ? "preliminary"
          : "critical";

  const sec5: CreativeDetailAccordionSection = {
    id: "financeiro",
    order: 5,
    title: "5) Financeiro — Sobrou dinheiro?",
    question: "Sobrou dinheiro?",
    status: sec5Status,
    statusLabel:
      p.contributionResult === null
        ? "Receita indisponível"
        : p.contributionResult > 0
          ? "Positivo"
          : p.isPartialCost
            ? "Resultado parcial"
            : "Negativo",
    defaultExpanded: focusSectionId === "financeiro",
    summaryText: `CPA: ${p.observedCpa !== null ? fmtBrl(p.observedCpa) : "—"} • Resultado: ${p.contributionResult !== null ? fmtBrl(p.contributionResult) : "—"}`,
    items: [
      {
        key: "cpa",
        label: "CPA observado vs Meta",
        value: p.observedCpa !== null ? fmtBrl(p.observedCpa) : "—",
        note: p.effectiveCpaTarget !== null ? `Meta: ${fmtBrl(p.effectiveCpaTarget)}` : "Definir meta de custo por compra",
        explain: {
          key: "cpa",
          label: "Custo por venda (CPA)",
          formattedValue: p.observedCpa !== null ? fmtBrl(p.observedCpa) : "—",
          simpleDefinition: "Quanto você investiu em mídia para gerar cada pedido principal confirmado.",
          filledFormula:
            p.reportedPurchases && p.reportedPurchases > 0
              ? `${fmtBrl(p.spend)} ÷ ${p.reportedPurchases} compra(s) = ${fmtBrl(p.observedCpa ?? 0)}.`
              : "Sem compras vinculadas confirmadas (nunca mostramos CPA de R$ 0,00).",
          referenceText:
            p.effectiveCpaTarget !== null
              ? `Meta: ${fmtBrl(p.effectiveCpaTarget)} | Equilíbrio: ${p.economics.cpaBreakEven !== null ? fmtBrl(p.economics.cpaBreakEven) : "—"}`
              : "Meta não definida — clique em Testes e limites para configurar",
          limitation: "Vendas sem anúncio identificado ficam fora da atribuição por anúncio.",
          suggestedAction: p.effectiveCpaTarget !== null ? "Compare o CPA com a meta e com o equilíbrio antes de mexer no orçamento." : "Definir meta de custo por compra em Testes e limites.",
        },
      },
      {
        key: "net_rev",
        label: "Receita líquida atribuída",
        value: p.netRevenue !== null ? fmtBrl(p.netRevenue) : "—",
        note: p.grossRoas !== null ? `ROAS bruto ${p.grossRoas.toFixed(2)}x` : undefined,
        explain: {
          key: "net_rev",
          label: "Receita líquida atribuída",
          formattedValue: p.netRevenue !== null ? fmtBrl(p.netRevenue) : "—",
          simpleDefinition: "Soma líquida após taxas da plataforma em pedidos aprovados (inclui bumps do mesmo checkout).",
          filledFormula:
            p.netRevenue !== null
              ? `Bruto: ${fmtBrl(p.grossRevenue)} → Líquido: ${fmtBrl(p.netRevenue)} em ${p.linkedMainOrders} checkout(s).`
              : "Integração de vendas falhou — receita exibida como — para não inventar zero.",
          referenceText: p.economics.roasTarget !== null ? `ROAS alvo: ${p.economics.roasTarget.toFixed(2)}x` : "Configure receita líquida por venda",
          limitation: p.unattributedSalesCount > 0 ? "Vendas sem anúncio identificado ficam separadas no resumo." : "Reembolsos são deduzidos.",
          suggestedAction: "Nunca somar receita de outro produto neste painel.",
        },
      },
      {
        key: "contrib",
        label: p.isPartialCost ? "Resultado após custos (Parcial)" : "Resultado após custos",
        value: p.contributionResult !== null ? fmtBrl(p.contributionResult) : "—",
        note: p.isPartialCost ? "Sem impostos/custos extras cadastrados" : undefined,
        explain: {
          key: "contrib",
          label: "Resultado após custos",
          formattedValue: p.contributionResult !== null ? fmtBrl(p.contributionResult) : "—",
          simpleDefinition: "Receita líquida menos custos extras configurados e custo efetivo de mídia.",
          filledFormula:
            p.contributionResult !== null
              ? `${fmtBrl(p.netRevenue ?? 0)} − ${fmtBrl(p.spend * p.economics.mediaCostMultiplierF)} (mídia) − ${fmtBrl((p.reportedPurchases ?? 0) * p.economics.additionalVariableCostC)} (custos) = ${fmtBrl(p.contributionResult)}.`
              : "Indisponível enquanto a fonte de receita estiver offline.",
          referenceText: "Positivo indica margem contribuída acima do investimento",
          limitation: p.isPartialCost ? "Resultado parcial (custos variáveis adicionais zerados)." : "Encargos deduzidos conforme configuração do produto.",
          suggestedAction: "Preencher receita líquida, custos e impostos de mídia para cálculo exato.",
        },
      },
    ],
  };

  return [sec1, sec2, sec3, sec4, sec5];
}

function buildTopVerdictV2(p: {
  creatives: CreativeDiagnosticRow[];
  totals: CreativeTableTotals;
  fiveKpis: DiagnosticFiveKpis;
  activeRoundLedger: ActiveRoundLedger | null;
  utmCoverage: UtmCoverageSummary;
  commercialIntegrationHealthy: boolean;
  hotmartApiError: boolean;
  cpaTarget: number | null;
  pausedAdsAvailableCount: number;
  profile: ProductFinancialProfileInput;
}): DiagnosticVerdictV2 {
  const { creatives, totals, fiveKpis, activeRoundLedger, utmCoverage } = p;

  if (creatives.length === 0) {
    if (p.pausedAdsAvailableCount > 0) {
      return {
        title: "Sem anúncios ativos neste recorte",
        sentences: [
          `Existem ${p.pausedAdsAvailableCount} anúncio(s) pausado(s) com dados históricos disponíveis.`,
          "Inclua os pausados ou alterne para o último período com entrega para analisá-los.",
        ],
        confidence: "baixa",
        confidenceReason: "Nenhum anúncio ativo com entrega no filtro selecionado.",
        primaryActionLabel: "Incluir pausados",
        primaryActionTarget: { type: "include_paused" },
        whyDetails: ["O filtro padrão prioriza anúncios ativos para evitar conclusões antigas sem avisar."],
        recommendations: [],
        requiredConversionPct: null,
        requiredConversionText: null,
      };
    }

    return {
      title: "Ainda não há dados de criativos neste recorte",
      sentences: [
        "Sincronize sua conta Meta Ads ou importe um CSV de anúncios para diagnosticar cada peça.",
        "Se já testou anúncios antes, ajuste as datas para o último período ativo.",
      ],
      confidence: "baixa",
      confidenceReason: "Nenhum anúncio encontrado no período selecionado.",
      primaryActionLabel: "Configurar testes e metas",
      primaryActionTarget: { type: "open_limits" },
      whyDetails: ["Não há linhas por anúncio nesta seleção."],
      recommendations: [],
      requiredConversionPct: null,
      requiredConversionText: null,
    };
  }

  const topWinner = creatives.find((c) =>
    ["Vencedor", "Rentável", "Promissor"].includes(c.decision.situation),
  );
  const priorityCreative =
    creatives.find((c) => c.decision.recommendPause) ??
    creatives.find((c) => c.decision.situationTone === "negative") ??
    creatives.find((c) => c.decision.situationTone === "warning") ??
    creatives[0];

  const reqTotals = computeRequiredConversionPct(
    totals.spend,
    totals.visits,
    p.cpaTarget,
  );

  let title = priorityCreative.decision.headline;
  const s1Parts: string[] = [];
  if (activeRoundLedger) {
    s1Parts.push(
      `Gasto no período de ${fmtBrl(totals.spend)} (${fmtBrl(activeRoundLedger.cumulativeSpend)} acumulado na rodada${
        activeRoundLedger.totalRemainingBalance !== null
          ? `, saldo ${fmtBrl(activeRoundLedger.totalRemainingBalance)}`
          : ""
      }).`,
    );
  } else {
    s1Parts.push(
      `Você investiu ${fmtBrl(totals.spend)} em ${creatives.length} criativo(s) e gerou ${totals.visits} visita(s).`,
    );
  }

  let s2 = priorityCreative.decision.explanation;
  if (!p.commercialIntegrationHealthy) {
    title = p.hotmartApiError
      ? "Integração Hotmart precisa de atenção antes de avaliar vendas"
      : "Ainda não dá para concluir resultado sem integração comercial";
    s2 =
      "Os custos de mídia por criativo estão corretos, mas a receita fica em — até a integração confirmar as compras.";
  } else if (fiveKpis.unattributedSalesCount > 0 && (fiveKpis.attributedSales ?? 0) === 0) {
    title = `${fiveKpis.unattributedSalesCount} venda(s) chegaram sem anúncio identificado`;
    s2 = `Cobertura UTM atual: ${utmCoverage.labelPtBr}. Ajuste as UTMs nos anúncios antes de pausar criativos.`;
  } else if (topWinner && !priorityCreative.decision.recommendPause) {
    title = `${topWinner.adName} traz resultado positivo no recorte`;
    s2 = topWinner.decision.explanation;
  } else if (reqTotals.explanation) {
    s2 = reqTotals.explanation;
  }

  const confidence: DiagnosticVerdictV2["confidence"] =
    !p.commercialIntegrationHealthy ||
    (totals.impressions < p.profile.sufficiency.minImpressionsForRate &&
      (fiveKpis.attributedSales ?? 0) === 0)
      ? "baixa"
      : utmCoverage.coveragePct !== null && utmCoverage.coveragePct < 80
        ? "media"
        : totals.visits >= 50 && (fiveKpis.attributedSales ?? 0) >= 3
          ? "alta"
          : "media";

  const confidenceReason =
    confidence === "baixa"
      ? !p.commercialIntegrationHealthy
        ? "Fonte de vendas não confirmada ou com erro no período."
        : `Amostra ainda inicial (${totals.impressions} impressões e ${totals.visits} visitas).`
      : confidence === "media"
        ? fiveKpis.unattributedSalesCount > 0
          ? `Cobertura UTM de ${utmCoverage.labelPtBr} deixa parte das vendas sem anúncio.`
          : "Amostra intermediária; acompanhe evolução de vendas vinculadas."
        : "Volume suficiente e fontes conciliadas neste recorte.";

  const recommendations: VerdictRecommendationV2[] = [];
  const usedIds = new Set<string>();
  const prioritizedPool = [
    ...creatives.filter((c) => c.decision.recommendPause),
    ...creatives.filter((c) => c.decision.situationTone === "negative"),
    ...creatives.filter((c) => c.decision.situationTone === "warning"),
    ...creatives.filter((c) => c.decision.situationTone === "lilac"),
    ...creatives,
  ];

  for (const cr of prioritizedPool) {
    if (recommendations.length >= 3) break;
    if (usedIds.has(cr.compositeKey)) continue;
    usedIds.add(cr.compositeKey);
    recommendations.push({
      id: `rec-${cr.compositeKey}`,
      priority: (recommendations.length + 1) as 1 | 2 | 3,
      title: `${cr.adName}: ${cr.decision.situation}`,
      observed: cr.decision.observedValues.join(" · "),
      reference:
        p.cpaTarget !== null
          ? `Meta CPA ${fmtBrl(p.cpaTarget)} | Custo/visita ref. ${fmtBrl(resolveV2References(p.profile).costPerVisitHigh)}`
          : "Defina a meta de custo por compra para completar a triagem",
      hypothesis: cr.decision.explanation,
      whereToChange: cr.decision.whereToChange,
      whatToPreserve: cr.decision.whatToPreserve,
      reevaluationCondition: cr.decision.reevaluationCondition,
      targetAdCompositeKey: cr.compositeKey,
      opensLimitsModal: cr.decision.whereToChange.includes("Testes e limites"),
    });
  }

  let primaryActionLabel = `Ver ${priorityCreative.adName}`;
  let primaryActionTarget: DiagnosticVerdictV2["primaryActionTarget"] = {
    type: "open_ad",
    adCompositeKey: priorityCreative.compositeKey,
  };

  if (!p.commercialIntegrationHealthy) {
    primaryActionLabel = "Verificar integração Hotmart";
    primaryActionTarget = { type: "open_hotmart" };
  } else if (p.cpaTarget === null) {
    primaryActionLabel = "Definir meta de custo por compra";
    primaryActionTarget = { type: "open_limits" };
  }

  const whyDetails = [
    `Escopo analisado: ${fiveKpis.scopeDescriptionPtBr}.`,
    `Cobertura de vendas vinculadas: ${utmCoverage.labelPtBr} (${utmCoverage.integrationCoveragePtBr}).`,
    ...priorityCreative.decision.observedValues,
    ...(priorityCreative.decision.missingEvidence.length > 0
      ? [`Falta confirmar: ${priorityCreative.decision.missingEvidence.join("; ")}.`]
      : []),
  ];

  return {
    title,
    sentences: [s1Parts.join(" "), s2],
    confidence,
    confidenceReason,
    primaryActionLabel,
    primaryActionTarget,
    whyDetails,
    recommendations,
    requiredConversionPct: reqTotals.pct,
    requiredConversionText: reqTotals.explanation,
  };
}


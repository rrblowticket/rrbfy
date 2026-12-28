import { campaignIdFromProfile, lowTicketInputs, resolveIntelligenceSettings } from "./low-ticket";
import { evaluateCampaignIntelligence } from "./intelligence";
import { evaluateCampaignDecision } from "./decision/decision-engine";
import {
  consolidateAndMatchCheckouts,
  reconcileOrders,
  resolveOutboundAvailability,
  roundDecimal,
  roundMoney,
  safeRatio,
  wilsonInterval95,
} from "./math";
import { computeProductEconomics, normalizeProfile } from "./profiles";
import { evaluateDiagnosticV2 } from "./v2";
import {
  ENGINE_VERSION,
  type AggregatedMetrics,
  type ConsolidatedCheckout,
  type CreativeFormat,
  type DailyTrendPoint,
  type DataAvailabilityState,
  type DiagnosticEntityNode,
  type DiagnosticEvaluationInput,
  type DiagnosticFinding,
  type DiagnosticRawMetaRow,
  type DiagnosticReport,
  type DiagnosticStageResult,
  type DiagnosticTelemetryRow,
  type EntityLevel,
  type FunnelStepMetric,
  type PersonaHookHypothesis,
  type ProductFinancialProfileInput,
  type RuleCode,
} from "./types";

function buildCalendarDates(since: string, until: string): string[] {
  const out: string[] = [];
  const start = new Date(`${since.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${until.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return out;
  }
  const cursor = new Date(start);
  let guard = 0;
  while (cursor <= end && guard < 366) {
    guard += 1;
    out.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

function resolveCreativeFormat(rows: DiagnosticRawMetaRow[]): CreativeFormat {
  let hasVideo = false;
  let hasCarousel = false;
  let hasImage = false;
  for (const r of rows) {
    const cf = (r.creativeFormat ?? "").toLowerCase();
    if (cf === "video") hasVideo = true;
    else if (cf === "carousel") hasCarousel = true;
    else if (cf === "image") hasImage = true;
    if (
      (r.videoPlays !== null && r.videoPlays !== undefined && r.videoPlays > 0) ||
      (r.video3sViews !== null && r.video3sViews !== undefined && r.video3sViews > 0) ||
      (r.thruplays !== null && r.thruplays !== undefined && r.thruplays > 0)
    ) {
      hasVideo = true;
    }
  }
  if (hasVideo) return "video";
  if (hasCarousel) return "carousel";
  if (hasImage) return "image";
  return "unknown";
}

function sumNullableMetric(
  rows: DiagnosticRawMetaRow[],
  pick: (r: DiagnosticRawMetaRow) => number | null | undefined,
): number | null {
  let hasAny = false;
  let total = 0;
  for (const r of rows) {
    const val = pick(r);
    if (val !== null && val !== undefined && Number.isFinite(val)) {
      hasAny = true;
      total += val;
    }
  }
  return hasAny ? total : null;
}

function weightedAvgVideoTime(rows: DiagnosticRawMetaRow[]): number | null {
  let weightedSum = 0;
  let weightTotal = 0;
  let plainSum = 0;
  let plainCount = 0;
  for (const r of rows) {
    if (r.videoAvgTimeSec === null || r.videoAvgTimeSec === undefined) continue;
    const weight = Number(r.videoPlays ?? r.impressions ?? 0);
    if (weight > 0) {
      weightedSum += r.videoAvgTimeSec * weight;
      weightTotal += weight;
    } else {
      plainSum += r.videoAvgTimeSec;
      plainCount += 1;
    }
  }
  if (weightTotal > 0) return roundDecimal(weightedSum / weightTotal, 2);
  if (plainCount > 0) return roundDecimal(plainSum / plainCount, 2);
  return null;
}

export function computeAggregatedMetrics(params: {
  rows: DiagnosticRawMetaRow[];
  exactCheckouts: ConsolidatedCheckout[];
  unattributedCheckouts: ConsolidatedCheckout[];
  deduplicatedReach?: number | null;
}): AggregatedMetrics {
  const { rows, exactCheckouts, unattributedCheckouts, deduplicatedReach } = params;

  let spend = 0;
  let impressions = 0;
  let reachSumDaily = 0;
  let linkClicks = 0;
  let lpv = 0;
  let atc = 0;
  let ic = 0;
  const distinctDays = new Set<string>();

  for (const r of rows) {
    if (r.impressions > 0 || r.spend > 0) {
      distinctDays.add(r.date);
    }
    spend += Number(r.spend || 0);
    impressions += Number(r.impressions || 0);
    reachSumDaily += Number(r.reach || 0);
    linkClicks += Number(r.linkClicks || 0);
    lpv += Number(r.landingPageViews || 0);
    atc += Number(r.addToCart || 0);
    ic += Number(r.initiateCheckout || 0);
  }

  spend = roundMoney(spend);

  const outbound = resolveOutboundAvailability(rows);
  const clicksTotal = sumNullableMetric(rows, (r) => r.totalClicks);
  const metaPurchases = sumNullableMetric(rows, (r) => r.metaPurchases);
  const metaPurchaseValueRaw = sumNullableMetric(rows, (r) => r.metaPurchaseValue);
  const metaPurchaseValue =
    metaPurchaseValueRaw !== null ? roundMoney(metaPurchaseValueRaw) : null;

  // Deduplicated reach policy:
  // Only valid when Graph API returned deduplicated reach for the range OR delivery spanned <= 1 day.
  // NEVER sum daily reach across multiple days and pretend it is unique reach!
  let reachDeduplicated: number | null = null;
  let reachIsApproxSum = false;
  if (deduplicatedReach !== undefined && deduplicatedReach !== null && deduplicatedReach >= 0) {
    reachDeduplicated = deduplicatedReach;
  } else if (distinctDays.size <= 1 && reachSumDaily > 0) {
    reachDeduplicated = reachSumDaily;
  } else if (reachSumDaily > 0) {
    reachIsApproxSum = true;
  }

  const frequency =
    reachDeduplicated !== null && reachDeduplicated > 0
      ? roundDecimal(impressions / reachDeduplicated, 2)
      : null;

  const cpm = safeRatio(spend, impressions, 1000);
  const ctrTotal = safeRatio(clicksTotal, impressions, 100);
  const cpcTotal = safeRatio(spend, clicksTotal);
  const ctrLink = safeRatio(linkClicks, impressions, 100);
  const cpcLink = safeRatio(spend, linkClicks);
  const ctrOutbound = safeRatio(outbound.sum, impressions, 100);
  const cpcOutbound = safeRatio(spend, outbound.sum);
  const clickSpreadRatio =
    outbound.sum !== null && linkClicks > 0 ? roundDecimal(outbound.sum / linkClicks, 3) : null;

  // Connect rate uses outbound_clicks cleanly when present; falls back to link_clicks ONLY with explicit warning flag.
  const connectDenominator =
    outbound.sum !== null ? outbound.sum : linkClicks > 0 ? linkClicks : null;
  const connectRateUsesLinkFallback = outbound.sum === null && linkClicks > 0;
  const connectRate = safeRatio(lpv, connectDenominator, 100);
  const costPerLpv = safeRatio(spend, lpv);
  const costPerIc = safeRatio(spend, ic);
  const icFromLpvRate = safeRatio(ic, lpv, 100);
  const icFromLinkRate = safeRatio(ic, linkClicks, 100);

  // Video metrics (meaningful only for video format; null for image/carousel)
  const creativeFormat = resolveCreativeFormat(rows);
  const isVideo = creativeFormat === "video";
  const videoPlays = isVideo ? sumNullableMetric(rows, (r) => r.videoPlays) : null;
  const video3sViews = isVideo ? sumNullableMetric(rows, (r) => r.video3sViews) : null;
  const thruplays = isVideo ? sumNullableMetric(rows, (r) => r.thruplays) : null;
  const videoAvgTimeSec = isVideo ? weightedAvgVideoTime(rows) : null;
  const videoP25 = isVideo ? sumNullableMetric(rows, (r) => r.videoP25) : null;
  const videoP50 = isVideo ? sumNullableMetric(rows, (r) => r.videoP50) : null;
  const videoP75 = isVideo ? sumNullableMetric(rows, (r) => r.videoP75) : null;
  const videoP95 = isVideo ? sumNullableMetric(rows, (r) => r.videoP95) : null;
  const videoP100 = isVideo ? sumNullableMetric(rows, (r) => r.videoP100) : null;

  const hookRate = isVideo ? safeRatio(video3sViews, impressions, 100) : null;
  const holdRate = isVideo ? safeRatio(thruplays, video3sViews, 100) : null;
  const videoCompletionRate = isVideo
    ? safeRatio(videoP100, videoPlays ?? video3sViews, 100)
    : null;
  const isShortVideoUnder15s =
    isVideo &&
    rows.some((r) => r.videoDurationSec !== null && r.videoDurationSec !== undefined && r.videoDurationSec > 0 && r.videoDurationSec < 15);

  // View A: Exact attributed checkouts
  const exactApproved = exactCheckouts.filter((c) => c.status === "approved");
  const exactPending = exactCheckouts.filter((c) => c.status === "pending");
  const exactRefunds = exactCheckouts.filter(
    (c) => c.status === "refunded" || c.status === "chargeback",
  );
  const exactChargebacks = exactCheckouts.filter((c) => c.status === "chargeback");

  const exactCheckoutsApproved = exactApproved.length;
  const exactItemsSold = exactApproved.reduce((acc, c) => acc + c.itemsCount, 0);
  const exactBumpCheckouts = exactApproved.filter((c) => c.hasBumpOrUpsell).length;
  const exactBumpRate = safeRatio(exactBumpCheckouts, exactCheckoutsApproved, 100);
  const exactGrossRevenue = roundMoney(exactApproved.reduce((acc, c) => acc + c.grossTotal, 0));
  const exactNetRevenue = roundMoney(exactApproved.reduce((acc, c) => acc + c.netTotal, 0));
  const exactPendingPixCount = exactPending.length;
  const exactPendingPixValue = roundMoney(exactPending.reduce((acc, c) => acc + c.netTotal, 0));
  const exactRefundsCount = exactRefunds.length;
  const exactRefundsAmount = roundMoney(exactRefunds.reduce((acc, c) => acc + c.grossTotal, 0));
  const exactChargebacksCount = exactChargebacks.length;

  const exactAov = safeRatio(exactNetRevenue, exactCheckoutsApproved);
  const exactCpa = safeRatio(spend, exactCheckoutsApproved);
  const exactRoas = safeRatio(exactNetRevenue, spend);
  const exactLpvToPurchaseRate = safeRatio(exactCheckoutsApproved, lpv, 100);
  const exactIcToPurchaseRate = safeRatio(exactCheckoutsApproved, ic, 100);
  const exactEpc = safeRatio(exactNetRevenue, outbound.sum ?? linkClicks);
  const exactRevenuePerLpv = safeRatio(exactNetRevenue, lpv);
  const exactWilsonLpvToPurchase = wilsonInterval95(exactCheckoutsApproved, lpv);
  const exactWilsonIcToPurchase = wilsonInterval95(exactCheckoutsApproved, ic);

  // View B: Fallback Commercial (unattributed + attributed in dashboard/period)
  const unattrApproved = unattributedCheckouts.filter((c) => c.status === "approved");
  const unattrPending = unattributedCheckouts.filter((c) => c.status === "pending");

  const unattributedCheckoutsApproved = unattrApproved.length;
  const unattributedNetRevenue = roundMoney(unattrApproved.reduce((acc, c) => acc + c.netTotal, 0));
  const commercialCheckoutsApproved = exactCheckoutsApproved + unattributedCheckoutsApproved;
  const commercialNetRevenue = roundMoney(exactNetRevenue + unattributedNetRevenue);
  const commercialCpa = safeRatio(spend, commercialCheckoutsApproved);
  const commercialRoas = safeRatio(commercialNetRevenue, spend);
  const commercialPendingPixCount = exactPendingPixCount + unattrPending.length;
  const commercialPendingPixValue = roundMoney(
    exactPendingPixValue + unattrPending.reduce((acc, c) => acc + c.netTotal, 0),
  );

  // View C: Meta Pixel
  const metaCpa = safeRatio(spend, metaPurchases);
  const metaRoas = safeRatio(metaPurchaseValue, spend);
  let divergenceMetaVsExactPct: number | null = null;
  if (metaPurchases !== null && (metaPurchases > 0 || exactCheckoutsApproved > 0)) {
    const denom = Math.max(1, exactCheckoutsApproved);
    divergenceMetaVsExactPct = roundDecimal(
      ((metaPurchases - exactCheckoutsApproved) / denom) * 100,
      1,
    );
  }

  return {
    spend,
    impressions,
    reachSumDaily,
    reachDeduplicated,
    reachIsApproxSum,
    frequency,
    cpm: cpm !== null ? roundMoney(cpm) : null,
    clicksTotal,
    ctrTotal: ctrTotal !== null ? roundDecimal(ctrTotal, 2) : null,
    cpcTotal: cpcTotal !== null ? roundMoney(cpcTotal) : null,
    linkClicks,
    ctrLink: ctrLink !== null ? roundDecimal(ctrLink, 2) : null,
    cpcLink: cpcLink !== null ? roundMoney(cpcLink) : null,
    outboundClicks: outbound.sum,
    ctrOutbound: ctrOutbound !== null ? roundDecimal(ctrOutbound, 2) : null,
    cpcOutbound: cpcOutbound !== null ? roundMoney(cpcOutbound) : null,
    outboundAvailability: outbound.state,
    clickSpreadRatio,
    lpv,
    connectRate: connectRate !== null ? roundDecimal(connectRate, 1) : null,
    connectRateUsesLinkFallback,
    costPerLpv: costPerLpv !== null ? roundMoney(costPerLpv) : null,
    atc,
    ic,
    costPerIc: costPerIc !== null ? roundMoney(costPerIc) : null,
    icFromLpvRate: icFromLpvRate !== null ? roundDecimal(icFromLpvRate, 2) : null,
    icFromLinkRate: icFromLinkRate !== null ? roundDecimal(icFromLinkRate, 2) : null,
    creativeFormat,
    videoPlays,
    video3sViews,
    thruplays,
    videoAvgTimeSec,
    videoP25,
    videoP50,
    videoP75,
    videoP95,
    videoP100,
    hookRate: hookRate !== null ? roundDecimal(hookRate, 2) : null,
    holdRate: holdRate !== null ? roundDecimal(holdRate, 2) : null,
    videoCompletionRate: videoCompletionRate !== null ? roundDecimal(videoCompletionRate, 2) : null,
    isShortVideoUnder15s,
    exactCheckoutsApproved,
    exactItemsSold,
    exactBumpCheckouts,
    exactBumpRate: exactBumpRate !== null ? roundDecimal(exactBumpRate, 1) : null,
    exactGrossRevenue,
    exactNetRevenue,
    exactAov: exactAov !== null ? roundMoney(exactAov) : null,
    exactCpa: exactCpa !== null ? roundMoney(exactCpa) : null,
    exactRoas: exactRoas !== null ? roundDecimal(exactRoas, 2) : null,
    exactLpvToPurchaseRate:
      exactLpvToPurchaseRate !== null ? roundDecimal(exactLpvToPurchaseRate, 2) : null,
    exactIcToPurchaseRate:
      exactIcToPurchaseRate !== null ? roundDecimal(exactIcToPurchaseRate, 2) : null,
    exactEpc: exactEpc !== null ? roundMoney(exactEpc) : null,
    exactRevenuePerLpv: exactRevenuePerLpv !== null ? roundMoney(exactRevenuePerLpv) : null,
    exactWilsonLpvToPurchase,
    exactWilsonIcToPurchase,
    exactPendingPixCount,
    exactPendingPixValue,
    exactRefundsCount,
    exactRefundsAmount,
    exactChargebacksCount,
    unattributedCheckoutsApproved,
    unattributedNetRevenue,
    commercialCheckoutsApproved,
    commercialNetRevenue,
    commercialCpa: commercialCpa !== null ? roundMoney(commercialCpa) : null,
    commercialRoas: commercialRoas !== null ? roundDecimal(commercialRoas, 2) : null,
    commercialPendingPixCount,
    commercialPendingPixValue,
    metaPurchases,
    metaPurchaseValue,
    metaCpa: metaCpa !== null ? roundMoney(metaCpa) : null,
    metaRoas: metaRoas !== null ? roundDecimal(metaRoas, 2) : null,
    divergenceMetaVsExactPct,
  };
}

function classifyEntityRule(params: {
  level: EntityLevel;
  id: string;
  name: string;
  metrics: AggregatedMetrics;
  economics: ReturnType<typeof computeProductEconomics>;
  profile: ProductFinancialProfileInput;
  unattributedCheckoutsCount: number;
  hotmartApiError: boolean;
  deliveryDaysCount: number;
}): {
  rule: RuleCode;
  recommendPause: boolean;
  pauseReason: string | null;
  finding: DiagnosticFinding;
  sampleSufficient: boolean;
  sampleWarning: string | null;
} {
  const {
    level,
    id,
    name,
    metrics,
    economics,
    profile,
    unattributedCheckoutsCount,
    hotmartApiError,
    deliveryDaysCount,
  } = params;
  const b = profile.benchmarks;
  const s = profile.sufficiency;

  const limit =
    level === "campaign" || level === "account"
      ? economics.campaignTestLimitEffective
      : economics.adTestLimitEffective;
  const minSpendForSample =
    economics.cpaTarget !== null
      ? roundMoney(economics.cpaTarget * s.minSpendFactorOfCpa)
      : limit;

  const hasEnoughImpressions = metrics.impressions >= s.minImpressionsForRate;
  const hasEnoughClicks =
    (metrics.outboundClicks ?? metrics.linkClicks) >= s.minClicksForConnect;
  const hasEnoughSpend =
    minSpendForSample !== null ? metrics.spend >= minSpendForSample : metrics.spend > 0;
  const hasConversions = metrics.exactCheckoutsApproved > 0;

  const effectiveSpend = economics.limitIsMediaOnly
    ? metrics.spend
    : economics.totalEffectiveMediaCost;

  const sampleSufficient =
    hasConversions ||
    (limit !== null && effectiveSpend >= limit) ||
    (hasEnoughImpressions && (hasEnoughClicks || hasEnoughSpend));

  let sampleWarning: string | null = null;
  if (!sampleSufficient) {
    sampleWarning = `Amostra inicial (${metrics.impressions} imp., ${metrics.linkClicks} cliques, R$ ${metrics.spend.toFixed(2)}). Evite conclusões precipitadas antes de atingir ${s.minImpressionsForRate} imp. ou o teto de teste.`;
  }

  // Rule F priority guard: Unviable financial math
  if (economics.isUnviable) {
    return {
      rule: "F",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient: false,
      sampleWarning,
      finding: {
        id: `finding-${level}-${id}-F-unviable`,
        ruleCode: "F",
        severity: "priority",
        title: "Regra F — Meta financeira unitária inviável",
        summary: economics.unviableReason ?? "Revise receita líquida, custos variáveis e margem.",
        whyItHappened: [
          "Com os parâmetros atuais, o CPA de break-even ou o CPA alvo calculado é <= 0.",
        ],
        actionPlan: [
          "Abra 'Testes & Limites → Configurar produto' e ajuste receita líquida L, custo C ou margem desejada m.",
        ],
        metricsSnapshot: [`Receita líq. L: R$ ${economics.netUnitRevenueL ?? 0}`],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule F: Integration error / Unattributed checkout gap masking sales
  if (
    metrics.exactCheckoutsApproved === 0 &&
    metrics.spend > 0 &&
    (hotmartApiError || unattributedCheckoutsCount > 0)
  ) {
    return {
      rule: "F",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient,
      sampleWarning:
        hotmartApiError
          ? "API Hotmart com erro 401: pode haver vendas não sincronizadas."
          : "Há vendas comerciais sem UTM neste dashboard no período.",
      finding: {
        id: `finding-${level}-${id}-F-tracking`,
        ruleCode: "F",
        severity: "high",
        title: "Regra F — Proteção contra pausa cega: falha ou lacuna de atribuição",
        summary: hotmartApiError
          ? "A API da Hotmart falhou na autenticação (401) e não há vendas atribuídas para esta entidade."
          : `Existem ${unattributedCheckoutsCount} venda(s) na Hotmart sem UTM no período. Pausar este anúncio agora pode desligar um vencedor mal rastreado.`,
        whyItHappened: [
          hotmartApiError
            ? "Credenciais OAuth da Hotmart ou webhook não confirmaram vendas recentes via API."
            : "Pedidos chegaram na Visão Comercial (Fallback) sem utm_campaign/utm_content ou sck/xcod reconhecido.",
        ],
        actionPlan: [
          hotmartApiError
            ? "Corrija Client ID / Client Secret da Hotmart em Integrações e clique em Sincronizar novamente."
            : "Verifique na seção de Integrações se o utm-script está na página de vendas e nos botões do checkout.",
          "Enquanto o tracking não estiver íntegro, compare pela Visão Comercial Total antes de decidir pausar.",
        ],
        metricsSnapshot: [
          `Gasto: R$ ${metrics.spend.toFixed(2)}`,
          `Vendas UTM Exata: ${metrics.exactCheckoutsApproved}`,
          `Vendas sem UTM no período: ${unattributedCheckoutsCount}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule A: Winning entity within target CPA
  if (
    metrics.exactCheckoutsApproved > 0 &&
    metrics.exactCpa !== null &&
    economics.cpaTarget !== null &&
    metrics.exactCpa <= economics.cpaTarget
  ) {
    const isSmallVol = metrics.exactCheckoutsApproved < 3;
    return {
      rule: "A",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient,
      sampleWarning,
      finding: {
        id: `finding-${level}-${id}-A`,
        ruleCode: "A",
        severity: isSmallVol ? "medium" : "info",
        title: isSmallVol
          ? "Regra A — Promissor abaixo do CPA alvo (validar consistência)"
          : "Regra A — Entidade lucrativa dentro do CPA alvo",
        summary: `${name} entregou ${metrics.exactCheckoutsApproved} checkout(s) aprovado(s) com CPA de R$ ${metrics.exactCpa.toFixed(2)} (alvo: R$ ${economics.cpaTarget.toFixed(2)}).`,
        whyItHappened: [
          `ROAS líquido atual de ${metrics.exactRoas ?? "-"}x e margem contribuída de ${economics.realizedMarginPct ?? "-"}%.`,
          isSmallVol
            ? "Volume ainda reduzido (< 3 vendas): observe estabilidade por mais dias antes de escalar forte."
            : "A oferta e o criativo sustentam aquisição abaixo do limite econômico.",
        ],
        actionPlan: [
          isSmallVol
            ? "Mantenha a entrega ativa e valide os próximos 1–2 checkouts antes de aumentar orçamento."
            : "Considere escala gradual (+15% a +20% no orçamento) sem reiniciar aprendizado bruscamente.",
        ],
        metricsSnapshot: [
          `CPA Exato: R$ ${metrics.exactCpa.toFixed(2)}`,
          `CPA Alvo: R$ ${economics.cpaTarget.toFixed(2)}`,
          `Vendas: ${metrics.exactCheckoutsApproved}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule B: Spend reached test limit with zero approved sales (when tracking isn't broken)
  if (
    metrics.exactCheckoutsApproved === 0 &&
    limit !== null &&
    effectiveSpend >= limit
  ) {
    const pauseReason = `Gasto acumulado (R$ ${effectiveSpend.toFixed(2)}) atingiu o limite de teste (R$ ${limit.toFixed(2)}) sem nenhuma venda aprovada atribuída.`;
    const extraHint =
      metrics.ic > 0
        ? `Houve ${metrics.ic} início(s) de checkout, sugerindo atrito no checkout/pagamento (também verifique Pix pendentes: ${metrics.exactPendingPixCount}).`
        : metrics.lpv > 0
          ? `Houve ${metrics.lpv} visualização(ões) de página sem gerar checkout — indique gargalo na oferta ou promessa da página.`
          : "Pouca chegada na página de destino — revise CTR do anúncio e velocidade de carregamento.";
    return {
      rule: "B",
      recommendPause: true,
      pauseReason,
      sampleSufficient: true,
      sampleWarning: null,
      finding: {
        id: `finding-${level}-${id}-B`,
        ruleCode: "B",
        severity: "priority",
        title: "Regra B — Teto de teste atingido sem vendas (recomendar pausa consultiva)",
        summary: `${name} atingiu R$ ${effectiveSpend.toFixed(2)} (teto R$ ${limit.toFixed(2)}) com 0 vendas aprovadas.`,
        whyItHappened: [pauseReason, extraHint],
        actionPlan: [
          "Avalie pausar no Gerenciador do Meta Ads (este painel é consultivo e não altera sua conta).",
          metrics.ic > 0
            ? "Revise checkout, meios de pagamento e recuperação de Pix."
            : metrics.lpv > 0
              ? "Troque o ângulo/promessa da dobra inicial ou teste novo criativo mais alinhado ao produto."
              : "Crie novas variações de gancho (3s) para elevar CTR de saída e Connect Rate.",
        ],
        metricsSnapshot: [
          `Gasto: R$ ${effectiveSpend.toFixed(2)} / R$ ${limit.toFixed(2)}`,
          `Cliques Link: ${metrics.linkClicks}`,
          `LPV: ${metrics.lpv} | IC: ${metrics.ic}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Insufficient sample check BEFORE failing on ratios when limit hasn't been reached
  if (!sampleSufficient) {
    return {
      rule: "F",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient: false,
      sampleWarning,
      finding: {
        id: `finding-${level}-${id}-F-sample`,
        ruleCode: "F",
        severity: "info",
        title: "Regra F — Amostra ainda insuficiente para conclusão estatística",
        summary: `${name} ainda possui amostra baixa (${metrics.impressions} impressões, R$ ${metrics.spend.toFixed(2)} investidos).`,
        whyItHappened: [
          `Recomenda-se ao menos ${s.minImpressionsForRate} impressões ou atingir o teto de teste (${limit ? `R$ ${limit.toFixed(2)}` : "definido"}) antes de cortar o criativo.`,
          deliveryDaysCount < s.minDeliveryDays
            ? `Apenas ${deliveryDaysCount} dia(s) com veiculação no período.`
            : "Volume de cliques/sessões ainda dentro da margem de variância estatística.",
        ],
        actionPlan: [
          "Mantenha em observação até atingir amostra mínima suficiente.",
          "Configure o teto de teste por anúncio em 'Testes & Limites' se desejar um corte automático de alerta.",
        ],
        metricsSnapshot: [
          `Impressões: ${metrics.impressions}`,
          `Gasto: R$ ${metrics.spend.toFixed(2)}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule C: Auction / Hook / Creative Attraction bottleneck
  const ctrUsed = metrics.ctrOutbound ?? metrics.ctrLink;
  const isBadHook =
    metrics.creativeFormat === "video" &&
    metrics.hookRate !== null &&
    metrics.hookRate < b.hookRateWarnLow;
  const isBadCtr = ctrUsed !== null && ctrUsed < b.ctrLinkWarnLow;
  const isHighCpm = metrics.cpm !== null && metrics.cpm > b.cpmBadHigh;
  const isFatigued =
    metrics.frequency !== null &&
    metrics.frequency >= b.frequencyFatigueHigh &&
    ctrUsed !== null &&
    ctrUsed < b.ctrFatigueMinPct;

  if (isBadCtr || isBadHook || isFatigued || (isHighCpm && metrics.exactCheckoutsApproved === 0)) {
    const reasons: string[] = [];
    if (isBadHook) {
      reasons.push(
        `Hook Rate (3s / Impressões) em ${metrics.hookRate}% (abaixo do referencial de ${b.hookRateWarnLow}%).`,
      );
    }
    if (isBadCtr) {
      reasons.push(
        `CTR ${metrics.ctrOutbound !== null ? "de saída" : "no link"} em ${ctrUsed}% (abaixo de ${b.ctrLinkWarnLow}%).`,
      );
    }
    if (isFatigued) {
      reasons.push(
        `Sinal de fadiga de criativo: frequência em ${metrics.frequency}x combinada com queda de CTR.`,
      );
    }
    if (isHighCpm) {
      reasons.push(`CPM em R$ ${metrics.cpm?.toFixed(2)} encarece a compra do clique.`);
    }

    return {
      rule: "C",
      recommendPause:
        Boolean(
          economics.cpaBreakEven !== null &&
            metrics.exactCpa !== null &&
            metrics.exactCpa > economics.cpaBreakEven,
        ) || false,
      pauseReason:
        economics.cpaBreakEven !== null &&
        metrics.exactCpa !== null &&
        metrics.exactCpa > economics.cpaBreakEven
          ? `CPA atual (R$ ${metrics.exactCpa.toFixed(2)}) acima do break-even (R$ ${economics.cpaBreakEven.toFixed(2)}) com gargalo de atração.`
          : null,
      sampleSufficient: true,
      sampleWarning: null,
      finding: {
        id: `finding-${level}-${id}-C`,
        ruleCode: "C",
        severity: isBadCtr && (ctrUsed ?? 0) < b.ctrLinkBadLow ? "priority" : "high",
        title: "Regra C — Gargalo de criativo, gancho ou leilão",
        summary: `${name} perde tráfego já no feed antes do usuário chegar à página.`,
        whyItHappened: reasons,
        actionPlan: [
          isBadHook
            ? "Teste 3 novos ganchos visuais e verbais nos primeiros 3 segundos direcionados à dor principal."
            : "Crie novos ângulos de chamada e headline no criativo para elevar a taxa de clique.",
          isFatigued ? "Renove os criativos do conjunto ou amplie segmentação para reduzir frequência." : "Compare este criativo lado a lado com o líder em CTR na tabela abaixo.",
        ],
        metricsSnapshot: [
          `CTR: ${ctrUsed ?? "-"}%`,
          `CPM: R$ ${metrics.cpm?.toFixed(2) ?? "-"}`,
          metrics.hookRate !== null ? `Hook 3s: ${metrics.hookRate}%` : `Formato: ${metrics.creativeFormat}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule D: Page Load (Connect Rate) or Page Promise -> IC bottleneck
  const isLowConnect =
    metrics.connectRate !== null &&
    (metrics.outboundClicks ?? metrics.linkClicks) >= s.minClicksForConnect &&
    metrics.connectRate < b.connectRateWarnLow;
  const isLowPageToIc =
    metrics.lpv >= s.minLpvForCheckout &&
    metrics.icFromLpvRate !== null &&
    metrics.icFromLpvRate < b.pageToIcWarnLow;

  if (isLowConnect || isLowPageToIc) {
    const reasons: string[] = [];
    if (isLowConnect) {
      reasons.push(
        `Connect Rate em ${metrics.connectRate}% (ideal >= ${b.connectRateWarnLow}%): perda expressiva entre o clique e o carregamento completo da página.${metrics.connectRateUsesLinkFallback ? " (Aproximado por cliques no link)" : ""}`,
      );
    }
    if (isLowPageToIc) {
      reasons.push(
        `Conversão da página para Initiate Checkout em ${metrics.icFromLpvRate}% (${metrics.ic} ICs em ${metrics.lpv} LPVs; benchmark >= ${b.pageToIcWarnLow}%).`,
      );
    }
    return {
      rule: "D",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient: true,
      sampleWarning: null,
      finding: {
        id: `finding-${level}-${id}-D`,
        ruleCode: "D",
        severity:
          metrics.connectRate !== null && metrics.connectRate < b.connectRateBadLow
            ? "priority"
            : "high",
        title: isLowConnect
          ? "Regra D — Queda no carregamento da página (Connect Rate baixo)"
          : "Regra D — Gargalo na oferta/página entre LPV e Checkout",
        summary: isLowConnect
          ? `${name} gera clique no anúncio, mas parte significativa desiste antes de disparar PageView/LPV.`
          : `Visitantes carregam a página de ${name}, mas poucos clicam para iniciar o checkout.`,
        whyItHappened: reasons,
        actionPlan: isLowConnect
          ? [
              "Teste o tempo de carregamento no 4G mobile (objetivo < 2,5s) e remova scripts/vídeos pesados no topo.",
              "Verifique redirecionamentos e se o Pixel/utm-script dispara logo na abertura da dobra.",
            ]
          : [
              "Alinhe a promessa da primeira dobra da página ao gancho do anúncio vencedor.",
              "Torne o CTA e a comparação de planos mais visíveis acima da dobra e ative a telemetria opcional de rolagem para medir retenção na página.",
            ],
        metricsSnapshot: [
          `Connect Rate: ${metrics.connectRate ?? "-"}%`,
          `LPV -> IC: ${metrics.icFromLpvRate ?? "-"}%`,
          `Custo/LPV: R$ ${metrics.costPerLpv?.toFixed(2) ?? "-"}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Rule E: Checkout Conversion / Payment / CPA Break-even breach
  const isLowIcPurchase =
    metrics.ic >= s.minCheckoutsForSales &&
    metrics.exactIcToPurchaseRate !== null &&
    metrics.exactIcToPurchaseRate < b.icToPurchaseWarnLow;
  const isOverBreakEven =
    economics.cpaBreakEven !== null &&
    metrics.exactCpa !== null &&
    metrics.exactCpa > economics.cpaBreakEven;

  if (isLowIcPurchase || isOverBreakEven || metrics.exactPendingPixCount > metrics.exactCheckoutsApproved) {
    const reasons: string[] = [];
    if (isOverBreakEven) {
      reasons.push(
        `CPA atual (R$ ${metrics.exactCpa?.toFixed(2)}) ultrapassou o break-even (R$ ${economics.cpaBreakEven?.toFixed(2)}).`,
      );
    }
    if (isLowIcPurchase) {
      reasons.push(
        `Taxa IC -> Compra em ${metrics.exactIcToPurchaseRate}% (benchmark >= ${b.icToPurchaseWarnLow}%).`,
      );
    }
    if (metrics.exactPendingPixCount > 0) {
      reasons.push(
        `${metrics.exactPendingPixCount} pedido(s) pendentes (ex. Pix aguardando pagamento, R$ ${metrics.exactPendingPixValue.toFixed(2)}) não entram no ROAS realizado.`,
      );
    }
    return {
      rule: "E",
      recommendPause: Boolean(isOverBreakEven),
      pauseReason: isOverBreakEven
        ? `CPA R$ ${metrics.exactCpa?.toFixed(2)} acima do break-even de R$ ${economics.cpaBreakEven?.toFixed(2)}.`
        : null,
      sampleSufficient: true,
      sampleWarning: null,
      finding: {
        id: `finding-${level}-${id}-E`,
        ruleCode: "E",
        severity: isOverBreakEven ? "priority" : "high",
        title: "Regra E — Gargalo de conversão no checkout ou CPA acima do break-even",
        summary: `${name} leva público ao checkout, mas o fechamento de pagamento está pressionando o CPA.`,
        whyItHappened: reasons,
        actionPlan: [
          "Teste recuperação automática de Pix pendente e cheque se há taxa/parcelamento desencorajador na Hotmart.",
          "Revise a clareza de garantia, bônus e order bump dentro do checkout.",
        ],
        metricsSnapshot: [
          `IC -> Compra: ${metrics.exactIcToPurchaseRate ?? "-"}%`,
          `CPA Exato: R$ ${metrics.exactCpa?.toFixed(2) ?? "-"}`,
          `Pix Pendentes: ${metrics.exactPendingPixCount}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  // Fallback when no rule triggered: distinguish 0 purchases vs proven profitable delivery
  if (metrics.exactCheckoutsApproved === 0) {
    return {
      rule: "A",
      recommendPause: false,
      pauseReason: null,
      sampleSufficient: false,
      sampleWarning: "Ainda sem compras vinculadas para conclusão definitiva.",
      finding: {
        id: `finding-${level}-${id}-A-monitor`,
        ruleCode: "A",
        severity: "info",
        title: "Em coleta — Ainda não há compras vinculadas para concluir",
        summary: `${name} ainda não atingiu o limite de teste nem registrou compras confirmadas no período.`,
        whyItHappened: [
          metrics.ic > 0
            ? `Gerou ${metrics.ic} início(s) de checkout sem compra vinculada até agora.`
            : "Sem compras vinculadas e sem estouro do limite de teste por anúncio até o momento.",
        ],
        actionPlan: [
          "Aguarde atingir a amostra mínima ou o teto configurado em Testes e limites antes de pausar.",
        ],
        metricsSnapshot: [
          `Gasto: R$ ${metrics.spend.toFixed(2)}`,
          `Vendas: ${metrics.exactCheckoutsApproved}`,
        ],
        scopeLevel: level,
        scopeId: id,
        scopeName: name,
      },
    };
  }

  return {
    rule: "A",
    recommendPause: false,
    pauseReason: null,
    sampleSufficient: true,
    sampleWarning: null,
    finding: {
      id: `finding-${level}-${id}-A-monitor`,
      ruleCode: "A",
      severity: "info",
      title: "Funil equilibrado em monitoramento",
      summary: `${name} não apresenta gargalos críticos no momento; acompanhe evolução até consolidar lucro acima da meta.`,
      whyItHappened: [
        "Indicadores principais de leilão, página e checkout estão dentro das faixas aceitáveis para a amostra atual.",
      ],
      actionPlan: [
        "Mantenha criativos e página em observação e registre novas variações na aba 'Testes e limites'.",
      ],
      metricsSnapshot: [
        `Gasto: R$ ${metrics.spend.toFixed(2)}`,
        `Vendas: ${metrics.exactCheckoutsApproved}`,
      ],
      scopeLevel: level,
      scopeId: id,
      scopeName: name,
    },
  };
}

function buildDiagnosticStages(params: {
  summary: AggregatedMetrics;
  economics: ReturnType<typeof computeProductEconomics>;
  profile: ProductFinancialProfileInput;
  hotmartHealth: DiagnosticEvaluationInput["hotmartHealth"];
  telemetrySummary: {
    hasTelemetryData: boolean;
    totalSessions: number;
    stagesCount: Record<string, number>;
    planClicks: Record<string, number>;
  };
  icIsMeasured: boolean;
  commercialIntegrationHealthy: boolean;
}): DiagnosticStageResult[] {
  const {
    summary,
    economics,
    profile,
    hotmartHealth,
    telemetrySummary,
    icIsMeasured,
    commercialIntegrationHealthy,
  } = params;
  const b = profile.benchmarks;
  const s = profile.sufficiency;

  const hasMeta = summary.impressions > 0 || summary.spend > 0;
  const heroScroll = telemetrySummary.stagesCount.scroll_50 ?? 0;
  const offerRead = telemetrySummary.stagesCount.offer_view ?? 0;
  const plansView = telemetrySummary.stagesCount.plans_view ?? 0;
  const ctaClicks = telemetrySummary.stagesCount.cta_click ?? 0;

  // Stage 1: Distribuição / Leilão
  const s1: DiagnosticStageResult = !hasMeta
    ? {
        id: "distribuicao_leilao",
        order: 1,
        name: "1. Distribuição e Leilão (CPM / Alcance)",
        shortName: "Leilão",
        status: "no_data",
        headline: "Sem entrega Meta no período selecionado",
        primaryMetricLabel: "CPM",
        primaryMetricValue: "—",
        benchmarkText: `Referência: até R$ ${b.cpmWarnHigh.toFixed(2)}`,
        availability: "missing",
        explanation: "Sincronize os dados da conta Meta Ads selecionada neste dashboard.",
        evidence: [],
      }
    : {
        id: "distribuicao_leilao",
        order: 1,
        name: "1. Distribuição e Leilão (CPM / Alcance)",
        shortName: "Leilão",
        status:
          summary.cpm === null
            ? "no_data"
            : summary.cpm > b.cpmBadHigh
              ? "critical"
              : summary.cpm > b.cpmWarnHigh
                ? "warning"
                : "healthy",
        headline:
          summary.cpm !== null && summary.cpm > b.cpmBadHigh
            ? "CPM elevado pressiona todo o funil"
            : summary.cpm !== null && summary.cpm > b.cpmWarnHigh
              ? "CPM em faixa de atenção"
              : "Custo de leilão saudável",
        primaryMetricLabel: "CPM",
        primaryMetricValue: summary.cpm !== null ? `R$ ${summary.cpm.toFixed(2)}` : "—",
        benchmarkText: `Alerta > R$ ${b.cpmWarnHigh.toFixed(2)} | Crítico > R$ ${b.cpmBadHigh.toFixed(2)}`,
        availability: summary.cpm !== null ? "ok" : "missing",
        explanation:
          "Mede o custo para alcançar 1.000 impressões. Alcance deduplicado só é exibido quando não há soma artificial de dias distintos.",
        evidence: [
          `Impressões: ${summary.impressions}`,
          summary.reachDeduplicated !== null
            ? `Alcance único: ${summary.reachDeduplicated} | Frequência: ${summary.frequency ?? "—"}x`
            : `Soma diária de alcance (não deduplicada): ${summary.reachSumDaily}`,
        ],
      };

  // Stage 2: Retenção / Gancho de Vídeo
  const isVideo = summary.creativeFormat === "video";
  const s2: DiagnosticStageResult = !hasMeta
    ? {
        id: "retencao_gancho",
        order: 2,
        name: "2. Retenção Inicial e Gancho (Vídeo 3s / Hold)",
        shortName: "Gancho",
        status: "no_data",
        headline: "Sem dados de entrega",
        primaryMetricLabel: "Hook Rate",
        primaryMetricValue: "—",
        benchmarkText: `Referência: >= ${b.hookRateWarnLow}%`,
        availability: "missing",
        explanation: "Aguardando dados do Meta Ads.",
        evidence: [],
      }
    : !isVideo
      ? {
          id: "retencao_gancho",
          order: 2,
          name: "2. Retenção Inicial e Gancho (Vídeo 3s / Hold)",
          shortName: "Gancho",
          status: "na",
          headline: "Não aplicável — criativo estático/imagem ou sem métricas de vídeo",
          primaryMetricLabel: "Hook Rate",
          primaryMetricValue: "N/A",
          benchmarkText: "Exclusivo para vídeos",
          availability: "na",
          explanation:
            "Para anúncios de imagem ou carrossel, Hook Rate e Hold Rate são N/A (nunca exibidos como zero falso).",
          evidence: [`Formato detectado: ${summary.creativeFormat}`],
        }
      : {
          id: "retencao_gancho",
          order: 2,
          name: "2. Retenção Inicial e Gancho (Vídeo 3s / Hold)",
          shortName: "Gancho",
          status:
            summary.impressions < s.minImpressionsForRate
              ? "insufficient"
              : summary.hookRate === null
                ? "no_data"
                : summary.hookRate < b.hookRateWarnLow
                  ? "critical"
                  : summary.holdRate !== null && summary.holdRate < b.holdRateWarnLow
                    ? "warning"
                    : "healthy",
          headline:
            summary.hookRate !== null && summary.hookRate < b.hookRateWarnLow
              ? "Gancho inicial fraco nos primeiros 3s"
              : summary.holdRate !== null && summary.holdRate < b.holdRateWarnLow
                ? "Bom gancho inicial, mas queda na retenção (Hold Rate)"
                : "Retenção de vídeo dentro da faixa saudável",
          primaryMetricLabel: "Hook Rate (3s)",
          primaryMetricValue: summary.hookRate !== null ? `${summary.hookRate}%` : "—",
          benchmarkText: `Hook >= ${b.hookRateWarnLow}% | Hold >= ${b.holdRateWarnLow}%`,
          availability: summary.hookRate !== null ? "ok" : "missing",
          explanation: summary.isShortVideoUnder15s
            ? "Atenção: para vídeos < 15s, ThruPlay da Meta equivale a assistir até o final."
            : "Hook Rate = Views 3s / Impressões; Hold Rate = ThruPlays / Views 3s.",
          evidence: [
            `3s Views: ${summary.video3sViews ?? "—"} | ThruPlays: ${summary.thruplays ?? "—"}`,
            `Hold Rate: ${summary.holdRate !== null ? `${summary.holdRate}%` : "—"} | Tempo médio: ${summary.videoAvgTimeSec ?? "—"}s`,
          ],
        };

  // Stage 3: Atração / Cliques
  const bestCtr = summary.ctrOutbound ?? summary.ctrLink;
  const ctrThreshold =
    summary.ctrOutbound !== null ? b.ctrOutboundWarnLow : b.ctrLinkWarnLow;
  const s3: DiagnosticStageResult = !hasMeta
    ? {
        id: "atracao_clique",
        order: 3,
        name: "3. Atração e Clique (CTR Link vs Saída)",
        shortName: "Clique",
        status: "no_data",
        headline: "Sem dados de clique",
        primaryMetricLabel: "CTR",
        primaryMetricValue: "—",
        benchmarkText: `>= ${b.ctrLinkWarnLow}%`,
        availability: "missing",
        explanation: "Sincronize o Meta Ads.",
        evidence: [],
      }
    : {
        id: "atracao_clique",
        order: 3,
        name: "3. Atração e Clique (CTR Link vs Saída)",
        shortName: "Clique",
        status:
          summary.impressions < s.minImpressionsForRate
            ? "insufficient"
            : bestCtr === null
              ? "no_data"
              : bestCtr < b.ctrLinkBadLow
                ? "critical"
                : bestCtr < ctrThreshold
                  ? "warning"
                  : "healthy",
        headline:
          bestCtr !== null && bestCtr < ctrThreshold
            ? "Baixa intenção de clique para a página externa"
            : "Atração de clique competitiva no feed",
        primaryMetricLabel:
          summary.ctrOutbound !== null ? "CTR de Saída" : "CTR no Link",
        primaryMetricValue: bestCtr !== null ? `${bestCtr}%` : "—",
        benchmarkText: `Referência >= ${ctrThreshold}%`,
        availability: bestCtr !== null ? "ok" : "missing",
        explanation:
          summary.outboundAvailability === "missing"
            ? "Cliques de saída (outbound_clicks) ainda não sincronizados; usando Cliques no link."
            : "Separa cliques totais, cliques no link e cliques de saída para o seu site.",
        evidence: [
          `Cliques Totais: ${summary.clicksTotal ?? "—"} | Cliques Link: ${summary.linkClicks} | Cliques Saída: ${summary.outboundClicks ?? "Não disponível"}`,
          `CPC Link: R$ ${summary.cpcLink?.toFixed(2) ?? "—"} | CPC Saída: R$ ${summary.cpcOutbound?.toFixed(2) ?? "—"}`,
        ],
      };

  // Stage 4: Carregamento da Página (Connect Rate)
  const s4: DiagnosticStageResult = !hasMeta
    ? {
        id: "carregamento_pagina",
        order: 4,
        name: "4. Carregamento de Página (Connect Rate)",
        shortName: "Página",
        status: "no_data",
        headline: "Sem dados de clique ou LPV",
        primaryMetricLabel: "Connect Rate",
        primaryMetricValue: "—",
        benchmarkText: `>= ${b.connectRateWarnLow}%`,
        availability: "missing",
        explanation: "Aguardando sincronização Meta Ads.",
        evidence: [],
      }
    : {
        id: "carregamento_pagina",
        order: 4,
        name: "4. Carregamento de Página (Connect Rate)",
        shortName: "Página",
        status:
          (summary.outboundClicks ?? summary.linkClicks) < s.minClicksForConnect
            ? "insufficient"
            : summary.connectRate === null
              ? "no_data"
              : summary.connectRate < b.connectRateBadLow
                ? "critical"
                : summary.connectRate < b.connectRateWarnLow
                  ? "warning"
                  : "healthy",
        headline:
          summary.connectRate !== null && summary.connectRate < b.connectRateWarnLow
            ? "Perda severa entre clique e carregamento da página"
            : "Velocidade de conexão/carregamento dentro do esperado",
        primaryMetricLabel: "Connect Rate",
        primaryMetricValue: summary.connectRate !== null ? `${summary.connectRate}%` : "—",
        benchmarkText: `Ideal >= ${b.connectRateWarnLow}% | Crítico < ${b.connectRateBadLow}%`,
        availability: summary.connectRate !== null ? "ok" : "missing",
        explanation: summary.connectRateUsesLinkFallback
          ? "Aviso: calculado por LPV / Cliques no Link (outbound_clicks ausente neste sync)."
          : "Calculado exatamente por Visualizações da Página de Destino (LPV) / Cliques de Saída.",
        evidence: [
          `LPVs: ${summary.lpv} | Custo/LPV: R$ ${summary.costPerLpv?.toFixed(2) ?? "—"}`,
        ],
      };

  // Stage 5: Oferta & Promessa (Telemetria opcional ou Proxy)
  const s5: DiagnosticStageResult = {
    id: "oferta_promessa",
    order: 5,
    name: "5. Leitura da Promessa e Oferta (Página Externa)",
    shortName: "Promessa",
    status: telemetrySummary.hasTelemetryData
      ? safeRatio(offerRead, telemetrySummary.totalSessions, 100) !== null &&
        (safeRatio(offerRead, telemetrySummary.totalSessions, 100) ?? 0) < 35
        ? "warning"
        : "healthy"
      : "no_data",
    headline: telemetrySummary.hasTelemetryData
      ? `${telemetrySummary.totalSessions} sessões externas com leitura medida`
      : "Telemetria externa opcional não instalada",
    primaryMetricLabel: telemetrySummary.hasTelemetryData ? "Chegaram na Oferta" : "Proxy LPV",
    primaryMetricValue: telemetrySummary.hasTelemetryData
      ? `${safeRatio(offerRead, telemetrySummary.totalSessions, 100)?.toFixed(1) ?? "0"}%`
      : `${summary.lpv} LPV`,
    benchmarkText: "Opcional via snippet de telemetria consentida",
    availability: telemetrySummary.hasTelemetryData ? "ok" : "missing",
    explanation: telemetrySummary.hasTelemetryData
      ? "Medição anônima (sem PII) de quantos visitantes rolam até 50% e veem o bloco da oferta."
      : "Sem telemetria externa instalada, esta etapa não finge dados de scroll; use o proxy LPV -> IC na etapa 7 ou ative o snippet opcional.",
    evidence: telemetrySummary.hasTelemetryData
      ? [
          `Scroll 50%: ${heroScroll} | Bloco oferta visto: ${offerRead}`,
        ]
      : [],
    requiresTelemetry: true,
  };

  // Stage 6: Tabela de Planos & CTA
  const s6: DiagnosticStageResult = {
    id: "tabela_planos_cta",
    order: 6,
    name: "6. Interação com Planos / CTA na Página",
    shortName: "Planos/CTA",
    status: telemetrySummary.hasTelemetryData
      ? safeRatio(ctaClicks, Math.max(1, plansView), 100) !== null &&
        (safeRatio(ctaClicks, Math.max(1, plansView), 100) ?? 0) < 15
        ? "warning"
        : "healthy"
      : "no_data",
    headline: telemetrySummary.hasTelemetryData
      ? `${ctaClicks} cliques em CTA registrados (${plansView} viram os planos)`
      : "Telemetria de planos/CTA não instalada (opcional)",
    primaryMetricLabel: "Cliques no CTA",
    primaryMetricValue: telemetrySummary.hasTelemetryData ? `${ctaClicks}` : "—",
    benchmarkText: "Captura cliques nos planos sem alterar utm-script.js",
    availability: telemetrySummary.hasTelemetryData ? "ok" : "missing",
    explanation: telemetrySummary.hasTelemetryData
      ? "Mostra interesse por cada plano/oferta comparada na página."
      : "Snippet leve em /api/diagnostico/telemetry mede cliques em botões de planos e checkout sem coletar dados pessoais.",
    evidence: Object.entries(telemetrySummary.planClicks).map(
      ([slot, count]) => `Plano ${slot}: ${count} clique(s)`,
    ),
    requiresTelemetry: true,
  };

  // Stage 7: Intenção / Initiate Checkout
  const s7: DiagnosticStageResult = {
    id: "intencao_checkout",
    order: 7,
    name: "7. Intenção de Compra (Visitas → Início de Checkout)",
    shortName: "Checkout",
    status: !icIsMeasured || !hasMeta
      ? "no_data"
      : summary.lpv < s.minLpvForCheckout
        ? "insufficient"
        : summary.icFromLpvRate !== null && summary.icFromLpvRate < b.pageToIcWarnLow
          ? "critical"
          : "healthy",
    headline: !icIsMeasured
      ? "Evento de início de checkout não medido neste recorte"
      : !hasMeta
        ? "Sem entrega Meta no período selecionado"
        : summary.lpv === 0
          ? "Sem visitas carregadas para avaliar avanço ao checkout"
          : summary.lpv < s.minLpvForCheckout
            ? "Amostra inicial de visitas insuficiente para avaliar avanço ao checkout"
            : summary.icFromLpvRate !== null && summary.icFromLpvRate < b.pageToIcWarnLow
              ? "Visitantes carregam a página mas não avançam para o checkout"
              : "Conversão da página para Início de Checkout saudável",
    primaryMetricLabel: "Visitas → Início de Checkout",
    primaryMetricValue: !icIsMeasured
      ? "Evento não medido"
      : summary.icFromLpvRate !== null
        ? `${summary.icFromLpvRate}%`
        : "—",
    benchmarkText: `Referência >= ${b.pageToIcWarnLow}%`,
    availability: icIsMeasured && summary.icFromLpvRate !== null ? "ok" : "missing",
    explanation:
      "Mede força combinada entre promessa da página, preço exibido e clareza do botão para o checkout.",
    evidence: [
      icIsMeasured
        ? `Inícios de checkout Meta: ${summary.ic} | Carrinhos: ${summary.atc}`
        : "Inícios de checkout: Evento não medido (ative no pixel ou importe CSV completo)",
      `Custo por início de checkout: ${summary.costPerIc !== null ? `R$ ${summary.costPerIc.toFixed(2)}` : "—"}`,
    ],
  };

  // Stage 8: Conversão Checkout / Pagamento
  const commercialBrokenNoSales = !commercialIntegrationHealthy && summary.exactCheckoutsApproved === 0;
  const s8: DiagnosticStageResult = {
    id: "conversao_checkout",
    order: 8,
    name: "8. Conversão de Checkout e Pagamento (Início de Checkout → Compra)",
    shortName: "Pagamento",
    status: !icIsMeasured
      ? "no_data"
      : summary.ic === 0
        ? !hasMeta && summary.exactCheckoutsApproved === 0
          ? "no_data"
          : "insufficient"
        : commercialBrokenNoSales
          ? "no_data"
          : summary.ic < s.minCheckoutsForSales && summary.exactCheckoutsApproved === 0
            ? "insufficient"
            : summary.exactIcToPurchaseRate !== null &&
                summary.exactIcToPurchaseRate < b.icToPurchaseWarnLow
              ? "critical"
              : summary.exactIcToPurchaseRate !== null
                ? "healthy"
                : "insufficient",
    headline: !icIsMeasured
      ? "Evento de início de checkout não medido"
      : summary.ic === 0
        ? "Sem inícios de checkout para avaliar"
        : commercialBrokenNoSales
          ? "Fonte de vendas sem confirmação — fechamento indisponível"
          : summary.ic < s.minCheckoutsForSales && summary.exactCheckoutsApproved === 0
            ? "Poucos inícios de checkout para avaliar fechamento"
            : summary.exactIcToPurchaseRate !== null &&
                summary.exactIcToPurchaseRate < b.icToPurchaseWarnLow
              ? "Queda entre abertura do checkout e pagamento aprovado"
              : "Conversão do checkout consistente",
    primaryMetricLabel: "Checkout → Compra (UTM)",
    primaryMetricValue: !icIsMeasured
      ? "Evento não medido"
      : summary.ic === 0
        ? "Sem inícios de checkout"
        : summary.exactIcToPurchaseRate !== null && commercialIntegrationHealthy
          ? `${summary.exactIcToPurchaseRate}%`
          : "—",
    benchmarkText: `Referência >= ${b.icToPurchaseWarnLow}%`,
    availability: !icIsMeasured || summary.ic === 0
      ? "missing"
      : commercialBrokenNoSales
        ? "integration_error"
        : summary.exactIcToPurchaseRate !== null
          ? "ok"
          : "missing",
    explanation:
      "Pix pendente fica separado e não entra como compra aprovada ou retorno realizado.",
    evidence: [
      `Pedidos aprovados (UTM): ${commercialIntegrationHealthy ? summary.exactCheckoutsApproved : "—"} | Pendentes (Pix/Boleto): ${summary.exactPendingPixCount} (R$ ${summary.exactPendingPixValue.toFixed(2)})`,
      summary.exactWilsonIcToPurchase && icIsMeasured && summary.ic > 0
        ? `Intervalo de confiança 95%: [${summary.exactWilsonIcToPurchase[0]}% .. ${summary.exactWilsonIcToPurchase[1]}%]`
        : "Sem inícios de checkout suficientes para avaliar conversão final",
    ],
  };

  // Stage 9: Order Bump & AOV
  const s9: DiagnosticStageResult = {
    id: "order_bump_aov",
    order: 9,
    name: "9. Order Bump, Upsell e Ticket Médio Líquido",
    shortName: "Bump/AOV",
    status:
      summary.exactCheckoutsApproved === 0
        ? "insufficient"
        : summary.exactBumpRate !== null && summary.exactBumpRate >= 15
          ? "healthy"
          : "warning",
    headline:
      summary.exactCheckoutsApproved === 0
        ? "Sem checkouts aprovados na amostra para medir Order Bump"
        : `Take-rate de Bump/Upsell: ${summary.exactBumpRate ?? 0}% (Ticket R$ ${summary.exactAov?.toFixed(2) ?? "0,00"})`,
    primaryMetricLabel: "Ticket Médio Líquido",
    primaryMetricValue: summary.exactAov !== null ? `R$ ${summary.exactAov.toFixed(2)}` : "—",
    benchmarkText: "Adicionais aumentam receita do pedido sem duplicar nº de vendas",
    availability: summary.exactAov !== null ? "ok" : "insufficient_sample",
    explanation:
      "Itens adicionais compartilham o mesmo pedido principal: aumentam a receita líquida sem reduzir artificialmente o custo por compra.",
    evidence: [
      `Pedidos únicos: ${summary.exactCheckoutsApproved} | Itens vendidos: ${summary.exactItemsSold}`,
      `Com adicional (bump/upsell): ${summary.exactBumpCheckouts} (${summary.exactBumpRate ?? 0}%)`,
    ],
  };

  // Stage 10: Atribuição, UTMs & Saúde da Integração
  const hotmartApiErr = hotmartHealth.api.status === "auth_error";
  const hotmartWebhookHealthy = hotmartHealth.webhook.status === "healthy";
  const hotmartBlind = hotmartApiErr && !hotmartWebhookHealthy;
  const hasGap = summary.unattributedCheckoutsApproved > 0;
  const s10: DiagnosticStageResult = {
    id: "atribuicao_utm",
    order: 10,
    name: "10. Atribuição UTM e Saúde Hotmart (API + Webhook)",
    shortName: "Tracking",
    status: hotmartBlind || !commercialIntegrationHealthy
      ? "critical"
      : hotmartApiErr ||
          hasGap ||
          (summary.divergenceMetaVsExactPct !== null &&
            Math.abs(summary.divergenceMetaVsExactPct) >= 35)
        ? "warning"
        : "healthy",
    headline: hotmartBlind
      ? "API Hotmart em erro 401 e Webhook sem eventos recentes"
      : !commercialIntegrationHealthy
        ? "Fonte de vendas sem confirmação no período"
        : hotmartApiErr
          ? hasGap
            ? `${summary.unattributedCheckoutsApproved} venda(s) sem UTM · API de histórico com erro 401`
            : "Webhook ativo em tempo real · API de histórico com erro 401"
          : hasGap
            ? `${summary.unattributedCheckoutsApproved} venda(s) na Hotmart sem anúncio identificado`
            : summary.commercialCheckoutsApproved === 0
              ? "Sem vendas aprovadas elegíveis no período para medir cobertura"
              : "Rastreamento UTM e canais Hotmart consistentes",
    primaryMetricLabel: "Cobertura UTM Exata",
    primaryMetricValue: hotmartBlind
      ? "Erro 401"
      : !commercialIntegrationHealthy && summary.commercialCheckoutsApproved === 0
        ? "Sem confirmação"
        : summary.commercialCheckoutsApproved > 0
          ? `${summary.exactCheckoutsApproved} de ${summary.commercialCheckoutsApproved} (${Math.round((summary.exactCheckoutsApproved / summary.commercialCheckoutsApproved) * 100)}%)`
          : "—",
    benchmarkText: `Meta Pixel: ${summary.metaPurchases ?? "—"} | UTM Exata: ${commercialIntegrationHealthy ? summary.exactCheckoutsApproved : "—"}`,
    availability: hotmartBlind || !commercialIntegrationHealthy ? "integration_error" : "ok",
    explanation:
      "Compara as vendas vinculadas a anúncios (UTM/sck/xcod) com o total aprovado na plataforma de vendas.",
    evidence: [
      `API Hotmart: ${hotmartHealth.api.status} | Webhook: ${hotmartHealth.webhook.status}`,
      commercialIntegrationHealthy
        ? `Receita vinculada: R$ ${summary.exactNetRevenue.toFixed(2)} | Comercial Total: R$ ${summary.commercialNetRevenue.toFixed(2)}`
        : "Receita mantida em — até a integração comercial confirmar dados",
    ],
  };

  // Stage 11: Unidade Econômica & Margem
  const s11: DiagnosticStageResult = {
    id: "unidade_economica",
    order: 11,
    name: "11. Economia do Produto (Meta de Custo por Compra e Margem)",
    shortName: "Econômico",
    status: economics.isUnviable
      ? "critical"
      : economics.marginStatus === "below_breakeven"
        ? "critical"
        : economics.marginStatus === "between_target_and_breakeven"
          ? "warning"
          : economics.marginStatus === "above_target"
            ? "healthy"
            : "insufficient",
    headline: economics.isUnviable
      ? "Modelo financeiro inviável"
      : economics.cpaTarget === null
        ? "Defina a meta de custo por compra para completar a triagem"
        : economics.contributionResult === null
          ? "Aguardando vendas confirmadas para calcular margem"
          : economics.contributionResult >= 0
            ? `Resultado após custos positivo: R$ ${economics.contributionResult.toFixed(2)}`
            : `Resultado após custos negativo no período: R$ ${economics.contributionResult.toFixed(2)}`,
    primaryMetricLabel: "Equilíbrio / Meta CPA",
    primaryMetricValue:
      economics.cpaBreakEven !== null
        ? `R$ ${economics.cpaBreakEven.toFixed(2)} / R$ ${economics.cpaTarget?.toFixed(2) ?? "—"}`
        : "Definir meta de custo por compra",
    benchmarkText: economics.isPartialCostMode
      ? "Cálculo parcial (custos extras = 0, multiplicador = 1x)"
      : `Custos extras=R$ ${economics.additionalVariableCostC.toFixed(2)} | Fator mídia=${economics.mediaCostMultiplierF}x`,
    availability: economics.cpaBreakEven !== null ? "ok" : "missing",
    explanation:
      "Calcula o limite máximo de custo por compra sem prejuízo (equilíbrio) e a meta desejada considerando margem e custos adicionais.",
    evidence: [
      `Retorno líquido: ${summary.exactRoas ?? "—"}x (Alvo: ${economics.roasTarget ?? "—"}x | Equilíbrio: ${economics.roasBreakEven ?? "—"}x)`,
      `Resultado após custos: ${economics.contributionResult !== null ? `R$ ${economics.contributionResult.toFixed(2)}` : "—"}`,
    ],
  };

  return [s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11];
}

function buildPersonaHypotheses(params: {
  summary: AggregatedMetrics;
  stages: DiagnosticStageResult[];
  unattributedCount: number;
}): PersonaHookHypothesis[] {
  const { summary, stages, unattributedCount } = params;
  const hypotheses: PersonaHookHypothesis[] = [];

  if (summary.creativeFormat === "video" && summary.hookRate !== null) {
    if (summary.hookRate < 25) {
      hypotheses.push({
        id: "hyp-hook-low",
        title: "Gancho visual/verbal não trava o scroll do público-alvo",
        category: "gancho",
        observation: `Hook Rate em ${summary.hookRate}% mostra alta rejeição antes dos 3 segundos.`,
        hypothesis: "A primeira cena está genérica ou abre com saudação lenta em vez da dor específica da persona.",
        suggestedTest: "Gravar 3 aberturas curtas (0–3s) começando com a situação concreta de risco ou perda financeira que o produto evita.",
        confidence: summary.impressions >= 1000 && summary.linkClicks >= 100 ? "alta" : "media",
      });
    } else if (summary.holdRate !== null && summary.holdRate < 15) {
      hypotheses.push({
        id: "hyp-hold-drop",
        title: "Curiosidade inicial funciona, mas a ponte até o CTA perde atenção",
        category: "gancho",
        observation: `Hook Rate saudável (${summary.hookRate}%), porém Hold Rate cai para ${summary.holdRate}%.`,
        hypothesis: "O meio do vídeo demora para provar o método ou explica detalhes técnicos antes de mostrar o benefício prático.",
        suggestedTest: "Reordenar o roteiro: Dor em 3s → Prova/Demo em 5–12s → Chamada direta para a página.",
        confidence: summary.impressions >= 1000 && summary.linkClicks >= 100 ? "alta" : "media",
      });
    }
  }

  if (summary.connectRate !== null && summary.connectRate < 70) {
    hypotheses.push({
      id: "hyp-connect-speed",
      title: "Desperdício de tráfego pago por latência ou abandono antes do LPV",
      category: "pagina",
      observation: `Connect Rate de ${summary.connectRate}% indica que parte dos cliques não conclui carregamento.`,
        hypothesis: "Peso excessivo no topo da página ou demora no redirecionamento mobile 4G.",
      suggestedTest: "Otimizar imagens acima da dobra (< 100 KB), adiar scripts não essenciais e validar novamente após 100 cliques.",
      confidence: summary.impressions >= 1000 && summary.linkClicks >= 100 ? "alta" : "media",
    });
  }

  if (summary.icFromLpvRate !== null && summary.icFromLpvRate < 8 && summary.lpv >= 50) {
    hypotheses.push({
      id: "hyp-persona-mismatch",
      title: "Desalinhamento entre expectativa gerada no anúncio e oferta da página",
      category: "persona",
      observation: `Apenas ${summary.icFromLpvRate}% dos LPVs avançam até o checkout.`,
      hypothesis: "O público atraído pelo criativo busca informação gratuita ou não enxerga valor imediato no ticket da primeira dobra.",
      suggestedTest: "Espelhar literalmente a headline da página na promessa do anúncio e testar comparação clara entre versão básica e completa.",
      confidence: "media",
    });
  }

  if (summary.exactPendingPixCount > 0 && summary.exactPendingPixCount >= summary.exactCheckoutsApproved) {
    hypotheses.push({
      id: "hyp-pix-friction",
      title: "Volume relevante de intenções paradas em Pix pendente",
      category: "oferta",
      observation: `${summary.exactPendingPixCount} Pix pendente(s) somando R$ ${summary.exactPendingPixValue.toFixed(2)}.`,
      hypothesis: "Compradores geram o código por curiosidade ou esquecem o pagamento sem sequência rápida de lembrete.",
      suggestedTest: "Ativar recuperação automática de Pix em 10–15 min e comparar taxa de conversão líquida nos últimos 7 dias.",
      confidence: "media",
    });
  }

  if (unattributedCount > 0) {
    hypotheses.push({
      id: "hyp-utm-loss",
      title: "Vendas sem UTM indicam passagem incompleta do sck/xcod",
      category: "tracking",
      observation: `${unattributedCount} venda(s) no período sem correspondência de anúncio.`,
      hypothesis: "Algum botão da página (ex.: botão de cabeçalho ou link de grupo) direciona ao checkout sem passar pelo script de captura UTM.",
      suggestedTest: "Auditar todos os links da página e confirmar que todos herdam os parâmetros UTM na URL.",
      confidence: summary.impressions >= 1000 && summary.linkClicks >= 100 ? "alta" : "media",
    });
  }

  if (hypotheses.length === 0 && stages.some((s) => s.status === "healthy")) {
    hypotheses.push({
      id: "hyp-creative-angle",
      title: "Base estável para testar variação de formato e público frio",
      category: "formato",
      observation: "Indicadores centrais não revelam quebra grave nesta janela.",
      hypothesis: "Comparar um criativo estático direto (checklist/benefício) contra o vídeo líder pode abrir leilão mais barato.",
      suggestedTest: "Subir 1 variação estática sob a mesma hipótese na aba 'Testes & Limites' com teto controlado.",
      confidence: "exploratoria",
    });
  }

  return hypotheses;
}

export function evaluateDiagnosticReport(input: DiagnosticEvaluationInput): DiagnosticReport {
  const profile = normalizeProfile(input.profile);
  const reconciledOrders = reconcileOrders(input.orders);
  const consolidatedCheckouts = consolidateAndMatchCheckouts(
    reconciledOrders,
    input.metaRows,
    profile.attributionWindowDays,
    input.organizationId || "org",
  );

  // Scope checkouts strictly into [since, until] inclusive
  const campaignScope = input.attributionView === "exact_utm" ? campaignIdFromProfile(profile) : null;
  const periodCheckouts = consolidatedCheckouts.filter(
    (c) => c.date >= input.since && c.date <= input.until &&
      (!campaignScope || (c.attributionState === "matched_entity" && c.matchedCampaignId === campaignScope)),
  );
  // Match against the full catalog before narrowing rows; names may be ambiguous.
  if (campaignScope) {
    input = {
      ...input,
      metaRows: input.metaRows.filter(r => r.campaignId === campaignScope),
      accountDeduplicatedReach: null,
      roundHistoryMetaRows: input.roundHistoryMetaRows?.filter(r => r.campaignId === campaignScope),
      commercialIntegrationHealthy:
        input.commercialIntegrationHealthy !== false &&
        !consolidatedCheckouts.some(
          (c) =>
            c.date >= input.since &&
            c.date <= input.until &&
            c.status === "approved" &&
            c.attributionState !== "matched_entity",
        ),
    };
  }
  const exactAllPeriodCheckouts = periodCheckouts.filter(
    (c) => c.attributionState === "matched_entity",
  );
  const unattributedCheckouts = periodCheckouts.filter(
    (c) => c.attributionState !== "matched_entity",
  );

  const summary = computeAggregatedMetrics({
    rows: input.metaRows,
    exactCheckouts: exactAllPeriodCheckouts,
    unattributedCheckouts,
    deduplicatedReach: input.accountDeduplicatedReach ?? null,
  });

  const activeNetRevenue =
    input.attributionView === "fallback_commercial"
      ? summary.commercialNetRevenue
      : input.attributionView === "meta_pixel"
        ? (summary.metaPurchaseValue ?? summary.exactNetRevenue)
        : summary.exactNetRevenue;

  const activeApprovedCount =
    input.attributionView === "fallback_commercial"
      ? summary.commercialCheckoutsApproved
      : input.attributionView === "meta_pixel"
        ? (summary.metaPurchases ?? summary.exactCheckoutsApproved)
        : summary.exactCheckoutsApproved;

  const observedAvgGross = safeRatio(summary.exactGrossRevenue, summary.exactCheckoutsApproved);
  const observedAvgNet = safeRatio(summary.exactNetRevenue, summary.exactCheckoutsApproved);

  const lowTicket = lowTicketInputs(profile, summary.exactCheckoutsApproved, observedAvgGross, observedAvgNet);
  const intelligenceSettings = resolveIntelligenceSettings(profile);
  if (intelligenceSettings) {
    const { bands, minimums, roas } = intelligenceSettings;
    profile.benchmarks = { ...profile.benchmarks,
      cpmWarnHigh:bands.cpm.healthy, cpmBadHigh:bands.cpm.critical ?? bands.cpm.healthy,
      ctrLinkWarnLow:bands.ctr.healthy, ctrLinkBadLow:bands.ctr.critical ?? bands.ctr.healthy,
      cpcLinkWarnHigh:bands.cpc.healthy, connectRateWarnLow:bands.connect.healthy, connectRateBadLow:bands.connect.critical ?? bands.connect.healthy,
      pageToIcWarnLow:bands.pageCheckout.healthy, pageToIcBadLow:bands.pageCheckout.critical ?? bands.pageCheckout.healthy,
      icToPurchaseWarnLow:bands.checkoutPurchase.healthy, icToPurchaseBadLow:bands.checkoutPurchase.critical ?? bands.checkoutPurchase.healthy,
      hookRateWarnLow:bands.hook.healthy, hookRateBadLow:bands.hook.critical ?? bands.hook.healthy,
      holdRateWarnLow:bands.hold.healthy, frequencyFatigueHigh:bands.frequency.healthy, roasGood:roas.healthy,
    };
    profile.sufficiency = { ...profile.sufficiency, minImpressionsForRate:minimums.impressions, minClicksForConnect:minimums.clicks,
      minLpvForCheckout:minimums.visits,minCheckoutsForSales:minimums.checkouts,minDeliveryDays:minimums.days,
      minOrdersForWinner:minimums.purchases,minSaleDaysForWinner:minimums.days,
    };
  }
  if (lowTicket?.amounts.cpv !== null && lowTicket?.amounts.cpv !== undefined) {
    profile.benchmarks = { ...profile.benchmarks, costPerVisitWarnHigh: lowTicket.amounts.cpv };
  }
  const economics = computeProductEconomics(
    profile,
    summary.spend,
    activeNetRevenue,
    activeApprovedCount,
    observedAvgGross,
    observedAvgNet,
  );

  const calendarDates = buildCalendarDates(input.since, input.until);
  const deliveryDatesSet = new Set(
    input.metaRows.filter((r) => r.impressions > 0 || r.spend > 0).map((r) => r.date),
  );

  // Daily series preserving gaps cleanly
  const dailySeries: DailyTrendPoint[] = calendarDates.map((date) => {
    const dayRows = input.metaRows.filter((r) => r.date === date);
    const dayExact = exactAllPeriodCheckouts.filter((c) => c.date === date);
    const dayUnattr = unattributedCheckouts.filter((c) => c.date === date);
    const dayAgg = computeAggregatedMetrics({
      rows: dayRows,
      exactCheckouts: dayExact,
      unattributedCheckouts: dayUnattr,
      deduplicatedReach: null,
    });
    return {
      date,
      spend: dayAgg.spend,
      impressions: dayAgg.impressions,
      reach: dayAgg.reachSumDaily,
      linkClicks: dayAgg.linkClicks,
      outboundClicks: dayAgg.outboundClicks,
      lpv: dayAgg.lpv,
      ic: dayAgg.ic,
      exactApprovedCheckouts: dayAgg.exactCheckoutsApproved,
      commercialApprovedCheckouts: dayAgg.commercialCheckoutsApproved,
      pendingPixCount: dayAgg.exactPendingPixCount,
      exactNetRevenue: dayAgg.exactNetRevenue,
      commercialNetRevenue: dayAgg.commercialNetRevenue,
      cpaExact: dayAgg.exactCpa,
      roasExact: dayAgg.exactRoas,
      connectRate: dayAgg.connectRate,
      ctrLink: dayAgg.ctrLink,
      isDeliveryGap: dayAgg.impressions === 0 && dayAgg.spend === 0,
    };
  });

  // Funnel steps
  const funnelClicks = summary.outboundClicks ?? summary.linkClicks;
  const funnelClicksLabel =
    summary.outboundClicks !== null ? "Cliques de Saída" : "Cliques no Link (aprox.)";
  const funnel: FunnelStepMetric[] = [
    {
      id: "impressions",
      label: "Impressões",
      count: summary.impressions,
      conversionFromPrev: null,
      cumulativeConversion: 100,
      costPerEvent: summary.cpm,
      wilson95: null,
      availability: summary.impressions > 0 ? "ok" : "missing",
    },
    ...(summary.creativeFormat === "video"
      ? [
          {
            id: "video_3s",
            label: "Views 3s (Gancho)",
            count: summary.video3sViews,
            conversionFromPrev: summary.hookRate,
            cumulativeConversion: summary.hookRate,
            costPerEvent: safeRatio(summary.spend, summary.video3sViews),
            wilson95:
              summary.video3sViews !== null
                ? wilsonInterval95(summary.video3sViews, summary.impressions)
                : null,
            availability: (summary.video3sViews !== null ? "ok" : "missing") as DataAvailabilityState,
          },
        ]
      : []),
    {
      id: "clicks",
      label: funnelClicksLabel,
      count: funnelClicks,
      conversionFromPrev: safeRatio(funnelClicks, summary.impressions, 100),
      cumulativeConversion: safeRatio(funnelClicks, summary.impressions, 100),
      costPerEvent: safeRatio(summary.spend, funnelClicks),
      wilson95: wilsonInterval95(funnelClicks, summary.impressions),
      availability: summary.outboundAvailability === "missing" && summary.linkClicks === 0 ? "missing" : "ok",
    },
    {
      id: "lpv",
      label: "Visualizações de Página (LPV)",
      count: summary.lpv,
      conversionFromPrev: summary.connectRate,
      cumulativeConversion: safeRatio(summary.lpv, summary.impressions, 100),
      costPerEvent: summary.costPerLpv,
      wilson95: wilsonInterval95(summary.lpv, funnelClicks),
      availability: summary.impressions > 0 ? "ok" : "missing",
      note: summary.connectRateUsesLinkFallback ? "Connect rate aproximado por link clicks" : undefined,
    },
    {
      id: "ic",
      label: "Initiate Checkout (IC)",
      count: summary.ic,
      conversionFromPrev: summary.icFromLpvRate,
      cumulativeConversion: safeRatio(summary.ic, Math.max(1, funnelClicks), 100),
      costPerEvent: summary.costPerIc,
      wilson95: wilsonInterval95(summary.ic, summary.lpv),
      availability: summary.impressions > 0 ? "ok" : "missing",
    },
    {
      id: "approved",
      label:
        input.attributionView === "fallback_commercial"
          ? "Checkouts Aprovados (Comercial Total)"
          : input.attributionView === "meta_pixel"
            ? "Compras (Pixel Meta)"
            : "Checkouts Aprovados (UTM Exata)",
      count: activeApprovedCount,
      conversionFromPrev: safeRatio(activeApprovedCount, summary.ic, 100),
      cumulativeConversion: safeRatio(activeApprovedCount, summary.lpv, 100),
      costPerEvent: safeRatio(summary.spend, activeApprovedCount),
      wilson95: wilsonInterval95(activeApprovedCount, summary.ic),
      availability: input.hotmartHealth.api.status === "auth_error" && activeApprovedCount === 0
        ? "integration_error"
        : "ok",
    },
  ];

  // Telemetry aggregation (session-deduplicated)
  const telemetryList: DiagnosticTelemetryRow[] = input.telemetryEvents ?? [];
  const sessions = new Set<string>();
  const stageSessions = new Map<string, Set<string>>();
  const planClicks: Record<string, number> = {};
  for (const ev of telemetryList) {
    if (ev.sessionKey) sessions.add(ev.sessionKey);
    if (!stageSessions.has(ev.stage)) stageSessions.set(ev.stage, new Set());
    if (ev.sessionKey) stageSessions.get(ev.stage)?.add(ev.sessionKey);
    if (ev.stage === "cta_click" && ev.planSlot) {
      planClicks[ev.planSlot] = (planClicks[ev.planSlot] ?? 0) + 1;
    }
  }
  const stagesCount: Record<string, number> = {};
  for (const [st, set] of stageSessions.entries()) {
    stagesCount[st] = set.size;
  }
  const telemetrySummary = {
    hasTelemetryData: telemetryList.length > 0,
    totalSessions: sessions.size,
    stagesCount,
    planClicks,
  };

  // Hierarchy: Campaign -> Adset -> Ad
  const hotmartApiError = input.hotmartHealth.api.status === "auth_error";
  const hotmartWebhookHealthy = input.hotmartHealth.webhook.status === "healthy";
  const hotmartCommercialBlind = hotmartApiError && !hotmartWebhookHealthy;
  const campGroups = new Map<string, DiagnosticRawMetaRow[]>();
  for (const r of input.metaRows) {
    const cid = r.campaignId || r.campaignName || "sem_campanha";
    const list = campGroups.get(cid) ?? [];
    list.push(r);
    campGroups.set(cid, list);
  }

  const allFindings: DiagnosticFinding[] = [];
  const hierarchy: DiagnosticEntityNode[] = [];

  for (const [campaignId, campRows] of campGroups.entries()) {
    const campName = campRows[0]?.campaignName || campaignId;
    const adsetGroups = new Map<string, DiagnosticRawMetaRow[]>();
    for (const r of campRows) {
      const asId = r.adsetId || r.adsetName || "__no_adset__";
      const list = adsetGroups.get(asId) ?? [];
      list.push(r);
      adsetGroups.set(asId, list);
    }

    const adsetNodes: DiagnosticEntityNode[] = [];

    for (const [adsetIdKey, adsetRows] of adsetGroups.entries()) {
      const adsetId = adsetIdKey === "__no_adset__" ? null : adsetIdKey;
      const adsetName = adsetRows[0]?.adsetName || adsetId;

      const adGroups = new Map<string, DiagnosticRawMetaRow[]>();
      for (const r of adsetRows) {
        const adKey = r.adId || r.adName || "__no_ad__";
        const list = adGroups.get(adKey) ?? [];
        list.push(r);
        adGroups.set(adKey, list);
      }

      const adNodes: DiagnosticEntityNode[] = [];

      for (const [adKey, adRows] of adGroups.entries()) {
        if (adKey === "__no_ad__") continue;
        const adName = adRows[0]?.adName || adKey;
        const adAccId = adRows[0]?.adAccountId;
        const adExact = exactAllPeriodCheckouts.filter(
          (c) => c.matchedAdId === adKey && (!c.matchedAccountId || !adAccId || c.matchedAccountId === adAccId),
        );
        const adMetrics = computeAggregatedMetrics({
          rows: adRows,
          exactCheckouts: adExact,
          unattributedCheckouts: [],
          deduplicatedReach: null,
        });
        const adEcon = computeProductEconomics(
          profile,
          adMetrics.spend,
          adMetrics.exactNetRevenue,
          adMetrics.exactCheckoutsApproved,
          safeRatio(adMetrics.exactGrossRevenue, adMetrics.exactCheckoutsApproved),
          safeRatio(adMetrics.exactNetRevenue, adMetrics.exactCheckoutsApproved),
        );
        const adDeliveryDays = new Set(
          adRows.filter((r) => r.impressions > 0 || r.spend > 0).map((r) => r.date),
        );
        const adSortedDates = [...adDeliveryDays].sort();
        const adDecision = classifyEntityRule({
          level: "ad",
          id: adKey,
          name: adName,
          metrics: adMetrics,
          economics: adEcon,
          profile,
          unattributedCheckoutsCount: unattributedCheckouts.filter((c) => c.status === "approved").length,
          hotmartApiError: hotmartCommercialBlind,
          deliveryDaysCount: adDeliveryDays.size,
        });
        allFindings.push(adDecision.finding);

        const sortedAdRows = [...adRows].sort((a, b) => a.date.localeCompare(b.date));
        const lastMetaRow = sortedAdRows[sortedAdRows.length - 1];
        adNodes.push({
          level: "ad",
          id: adKey,
          name: adName,
          campaignId,
          campaignName: campName,
          adsetId,
          adsetName,
          adId: adKey,
          adName,
          effectiveStatus: lastMetaRow?.effectiveStatus ?? lastMetaRow?.status ?? "ACTIVE",
          pausedAt: lastMetaRow?.pausedAt ?? null,
          budget: Number(lastMetaRow?.budget ?? 0),
          budgetType: lastMetaRow?.budgetType ?? null,
          creativeFormat: adMetrics.creativeFormat,
          thumbnailUrl: adRows.find((r) => r.thumbnailUrl)?.thumbnailUrl ?? null,
          videoDurationSec: adRows.find((r) => r.videoDurationSec)?.videoDurationSec ?? null,
          deliveryDaysCount: adDeliveryDays.size,
          lastDeliveryDate: adSortedDates[adSortedDates.length - 1] ?? null,
          metrics: adMetrics,
          economics: adEcon,
          ruleTriggered: adDecision.rule,
          recommendPause: adDecision.recommendPause,
          pauseReason: adDecision.pauseReason,
          priorityFinding: adDecision.finding,
          sampleSufficientForDecision: adDecision.sampleSufficient,
          sampleWarning: adDecision.sampleWarning,
          children: [],
        });
      }

      if (adsetId) {
        const asExact = exactAllPeriodCheckouts.filter((c) => c.matchedAdsetId === adsetId);
        const asMetrics = computeAggregatedMetrics({
          rows: adsetRows,
          exactCheckouts: asExact,
          unattributedCheckouts: [],
          deduplicatedReach: null,
        });
        const asEcon = computeProductEconomics(
          profile,
          asMetrics.spend,
          asMetrics.exactNetRevenue,
          asMetrics.exactCheckoutsApproved,
          safeRatio(asMetrics.exactGrossRevenue, asMetrics.exactCheckoutsApproved),
          safeRatio(asMetrics.exactNetRevenue, asMetrics.exactCheckoutsApproved),
        );
        const asDeliveryDays = new Set(
          adsetRows.filter((r) => r.impressions > 0 || r.spend > 0).map((r) => r.date),
        );
        const asSortedDates = [...asDeliveryDays].sort();
        const asDecision = classifyEntityRule({
          level: "adset",
          id: adsetId,
          name: adsetName || adsetId,
          metrics: asMetrics,
          economics: asEcon,
          profile,
          unattributedCheckoutsCount: unattributedCheckouts.filter((c) => c.status === "approved").length,
          hotmartApiError: hotmartCommercialBlind,
          deliveryDaysCount: asDeliveryDays.size,
        });
        allFindings.push(asDecision.finding);

        const sortedAdsetRows = [...adsetRows].sort((a, b) => a.date.localeCompare(b.date));
        const lastRow = sortedAdsetRows[sortedAdsetRows.length - 1];
        adNodes.sort((a, b) => b.metrics.spend - a.metrics.spend);
        adsetNodes.push({
          level: "adset",
          id: adsetId,
          name: adsetName || adsetId,
          campaignId,
          campaignName: campName,
          adsetId,
          adsetName,
          adId: null,
          adName: null,
          effectiveStatus: lastRow?.effectiveStatus ?? lastRow?.status ?? "ACTIVE",
          pausedAt: lastRow?.pausedAt ?? null,
          budget: Number(lastRow?.budget ?? 0),
          budgetType: lastRow?.budgetType ?? null,
          creativeFormat: asMetrics.creativeFormat,
          thumbnailUrl: null,
          videoDurationSec: null,
          deliveryDaysCount: asDeliveryDays.size,
          lastDeliveryDate: asSortedDates[asSortedDates.length - 1] ?? null,
          metrics: asMetrics,
          economics: asEcon,
          ruleTriggered: asDecision.rule,
          recommendPause: asDecision.recommendPause,
          pauseReason: asDecision.pauseReason,
          priorityFinding: asDecision.finding,
          sampleSufficientForDecision: asDecision.sampleSufficient,
          sampleWarning: asDecision.sampleWarning,
          children: adNodes,
        });
      }
    }

    const campExact = exactAllPeriodCheckouts.filter((c) => c.matchedCampaignId === campaignId);
    const campMetrics = computeAggregatedMetrics({
      rows: campRows,
      exactCheckouts: campExact,
      unattributedCheckouts: [],
      deduplicatedReach: null,
    });
    const campEcon = computeProductEconomics(
      profile,
      campMetrics.spend,
      campMetrics.exactNetRevenue,
      campMetrics.exactCheckoutsApproved,
      safeRatio(campMetrics.exactGrossRevenue, campMetrics.exactCheckoutsApproved),
      safeRatio(campMetrics.exactNetRevenue, campMetrics.exactCheckoutsApproved),
    );
    const campDeliveryDays = new Set(
      campRows.filter((r) => r.impressions > 0 || r.spend > 0).map((r) => r.date),
    );
    const campSortedDates = [...campDeliveryDays].sort();
    const campDecision = classifyEntityRule({
      level: "campaign",
      id: campaignId,
      name: campName,
      metrics: campMetrics,
      economics: campEcon,
      profile,
      unattributedCheckoutsCount: unattributedCheckouts.filter((c) => c.status === "approved").length,
      hotmartApiError: hotmartCommercialBlind,
      deliveryDaysCount: campDeliveryDays.size,
    });
    allFindings.push(campDecision.finding);

    const sortedCampRows = [...campRows].sort((a, b) => a.date.localeCompare(b.date));
    const lastCampRow = sortedCampRows[sortedCampRows.length - 1];
    adsetNodes.sort((a, b) => b.metrics.spend - a.metrics.spend);
    hierarchy.push({
      level: "campaign",
      id: campaignId,
      name: campName,
      campaignId,
      campaignName: campName,
      adsetId: null,
      adsetName: null,
      adId: null,
      adName: null,
      effectiveStatus: lastCampRow?.effectiveStatus ?? lastCampRow?.status ?? "ACTIVE",
      pausedAt: lastCampRow?.pausedAt ?? null,
      budget: Number(lastCampRow?.budget ?? 0),
      budgetType: lastCampRow?.budgetType ?? null,
      creativeFormat: campMetrics.creativeFormat,
      thumbnailUrl: null,
      videoDurationSec: null,
      deliveryDaysCount: campDeliveryDays.size,
      lastDeliveryDate: campSortedDates[campSortedDates.length - 1] ?? null,
      metrics: campMetrics,
      economics: campEcon,
      ruleTriggered: campDecision.rule,
      recommendPause: campDecision.recommendPause,
      pauseReason: campDecision.pauseReason,
      priorityFinding: campDecision.finding,
      sampleSufficientForDecision: campDecision.sampleSufficient,
      sampleWarning: campDecision.sampleWarning,
      children: adsetNodes,
    });
  }

  hierarchy.sort((a, b) => b.metrics.spend - a.metrics.spend);

  // Account-level priority finding & up to 3 secondary actions
  const accountDecision = classifyEntityRule({
    level: "account",
    id: input.dashboardId ?? "default",
    name: input.dashboardName,
    metrics: summary,
    economics,
    profile,
    unattributedCheckoutsCount: unattributedCheckouts.filter((c) => c.status === "approved").length,
    hotmartApiError: hotmartCommercialBlind,
    deliveryDaysCount: deliveryDatesSet.size,
  });

  const severityOrder: Record<DiagnosticFinding["severity"], number> = {
    priority: 0,
    high: 1,
    medium: 2,
    info: 3,
  };

  const sortedFindings = [...allFindings].sort((a, b) => {
    const sDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sDiff !== 0) return sDiff;
    return a.id.localeCompare(b.id);
  });

  const anyExplicitIcFalse = input.metaRows.some((r) => r.icMeasured === false);
  const allIcNull =
    input.metaRows.length > 0 &&
    input.metaRows.every((r) => r.initiateCheckout === null || r.initiateCheckout === undefined);
  const icIsMeasured =
    !anyExplicitIcFalse &&
    !allIcNull &&
    !(input.icTrackingConfigured === false && summary.ic === 0);

  const commercialIntegrationHealthy =
    input.commercialIntegrationHealthy !== undefined
      ? input.commercialIntegrationHealthy
      : !hotmartCommercialBlind &&
        (hotmartWebhookHealthy ||
          input.hotmartHealth.api.status === "connected" ||
          input.orders.length > 0);

  const stages = buildDiagnosticStages({
    summary,
    economics,
    profile,
    hotmartHealth: input.hotmartHealth,
    telemetrySummary,
    icIsMeasured,
    commercialIntegrationHealthy,
  });

  const v2 = evaluateDiagnosticV2({
    input,
    profile,
    economics,
    periodCheckouts,
    exactMatchedCheckouts: exactAllPeriodCheckouts,
    unattributedCheckouts,
  });

  const priorityFinding = sortedFindings.find((f) => f.severity === "priority") ?? accountDecision.finding;
  const secondaryActions = sortedFindings
    .filter((f) => f.id !== priorityFinding.id && f.severity !== "info")
    .slice(0, 3);

  const hypotheses = buildPersonaHypotheses({
    summary,
    stages,
    unattributedCount: unattributedCheckouts.filter((c) => c.status === "approved").length,
  });

  // Historical gap warning if commercialCoverageStart is later than since
  let historicalGapWarning: string | null = null;
  if (
    profile.commercialCoverageStart &&
    input.since < profile.commercialCoverageStart &&
    input.hotmartHealth.api.status !== "connected"
  ) {
    historicalGapWarning = `Pedidos Hotmart estão cobertos apenas a partir de ${profile.commercialCoverageStart}. Dias anteriores (${input.since} a ${profile.commercialCoverageStart}) podem mostrar mídia sem compras por falta de cobertura histórica da API.`;
  } else if (hotmartApiError && !hotmartWebhookHealthy) {
    historicalGapWarning =
      "A API oficial da Hotmart está retornando erro 401 e o Webhook não registrou eventos recentes.";
  } else if (hotmartApiError && hotmartWebhookHealthy) {
    historicalGapWarning =
      "Webhook Hotmart ativo em tempo real; erro 401 afeta apenas a importação de histórico via API REST.";
  }

  const trustReasons: string[] = [];
  let overallTrustLabel: DiagnosticReport["dataQuality"]["overallTrustLabel"] = "confiavel";

  if (hotmartCommercialBlind || !input.hotmartHealth.webhook.configured) {
    overallTrustLabel = "acao_necessaria_integracao";
    if (hotmartCommercialBlind) trustReasons.push("API oficial da Hotmart retornou 401 e o webhook não registrou eventos recentes.");
    if (!input.hotmartHealth.webhook.configured) trustReasons.push("Webhook Hotmart não configurado neste usuário.");
  } else if (summary.impressions < profile.sufficiency.minImpressionsForRate) {
    overallTrustLabel = "amostra_insuficiente";
    trustReasons.push(
      `Impressões (${summary.impressions}) ainda abaixo do mínimo de ${profile.sufficiency.minImpressionsForRate} para taxas estáveis.`,
    );
  } else if (
    summary.connectRateUsesLinkFallback ||
    summary.unattributedCheckoutsApproved > 0 ||
    summary.reachIsApproxSum ||
    historicalGapWarning !== null
  ) {
    overallTrustLabel = "parcial";
    if (summary.connectRateUsesLinkFallback) {
      trustReasons.push("Cliques de saída (outbound_clicks) ainda ausentes; Connect Rate aproximado por Cliques no Link.");
    }
    if (summary.unattributedCheckoutsApproved > 0) {
      trustReasons.push(`${summary.unattributedCheckoutsApproved} compra(s) sem UTM capturada no período.`);
    }
    if (summary.reachIsApproxSum) {
      trustReasons.push("Alcance deduplicado multi-dia ausente; frequência agregada omitida para evitar distorção.");
    }
    if (historicalGapWarning) {
      trustReasons.push(historicalGapWarning);
    }
  } else {
    trustReasons.push("Meta Ads e Hotmart conciliados dentro dos critérios de amostra.");
  }

  const intelligence = campaignScope
    ? evaluateCampaignIntelligence({
        summary,
        rows: input.metaRows,
        checkouts: periodCheckouts,
        profile,
        economics,
        commercialConfirmed: commercialIntegrationHealthy,
        icTrackingConfigured: input.icTrackingConfigured === true,
        historicalGap: !!historicalGapWarning,
        deliveryDays: deliveryDatesSet.size,
        partialDay: input.isPartialDay === true,
      })
    : null;

  const normalizedSelectedAdsetId =
    input.selectedAdsetId &&
    input.selectedAdsetId.trim() !== "" &&
    input.selectedAdsetId.trim().toLowerCase() !== "all"
      ? input.selectedAdsetId.trim()
      : null;

  const decision = campaignScope
    ? (() => {
        const isAdsetScope = Boolean(normalizedSelectedAdsetId);
        const decisionLevel: "campaign" | "adset" = isAdsetScope ? "adset" : "campaign";
        const decisionRows = isAdsetScope
          ? input.metaRows.filter(
              (r) => r.campaignId === campaignScope && r.adsetId === normalizedSelectedAdsetId,
            )
          : input.metaRows;
        const decisionCheckouts = isAdsetScope
          ? exactAllPeriodCheckouts.filter(
              (c) =>
                c.matchedCampaignId === campaignScope &&
                c.matchedAdsetId === normalizedSelectedAdsetId,
            )
          : periodCheckouts;
        const decisionExactCheckouts = decisionCheckouts.filter(
          (c) => c.attributionState === "matched_entity",
        );

        const deliveryRowsForDecision = decisionRows.filter(
          (r) =>
            r.impressions > 0 ||
            r.spend > 0 ||
            r.linkClicks > 0 ||
            r.landingPageViews > 0 ||
            (r.initiateCheckout ?? 0) > 0,
        );
        const deliveryDatesDecision = new Set(deliveryRowsForDecision.map((r) => r.date));
        const granularMap = new Map<string, Set<"detail" | "aggregate">>();
        for (const r of deliveryRowsForDecision) {
          const key = `${r.adAccountId}:${r.campaignId}:${r.date}`;
          const set = granularMap.get(key) ?? new Set<"detail" | "aggregate">();
          set.add(r.adId ? "detail" : "aggregate");
          granularMap.set(key, set);
        }
        const duplicateLevel = [...granularMap.values()].some((s) => s.size > 1);
        const mediaCurrencies = deliveryRowsForDecision
          .map((r) => r.currency)
          .filter((c): c is string => typeof c === "string" && c.trim().length > 0);

        const decisionSummary = isAdsetScope
          ? computeAggregatedMetrics({
              rows: decisionRows,
              exactCheckouts: decisionExactCheckouts,
              unattributedCheckouts: [],
            })
          : summary;

        const decisionObservedGross =
          decisionSummary.exactCheckoutsApproved > 0
            ? decisionSummary.exactGrossRevenue / decisionSummary.exactCheckoutsApproved
            : null;
        const decisionObservedNet =
          decisionSummary.exactCheckoutsApproved > 0
            ? decisionSummary.exactNetRevenue / decisionSummary.exactCheckoutsApproved
            : null;

        const decisionEconomics = isAdsetScope
          ? computeProductEconomics(
              profile,
              decisionSummary.spend,
              decisionSummary.exactNetRevenue,
              decisionSummary.exactCheckoutsApproved,
              decisionObservedGross,
              decisionObservedNet,
            )
          : economics;

        const decisionIntelligence =
          isAdsetScope && decisionRows.length > 0
            ? evaluateCampaignIntelligence({
                summary: decisionSummary,
                rows: decisionRows,
                checkouts: decisionExactCheckouts,
                profile,
                economics: decisionEconomics,
                commercialConfirmed: commercialIntegrationHealthy,
                icTrackingConfigured: input.icTrackingConfigured === true,
                historicalGap: !!historicalGapWarning,
                deliveryDays: deliveryDatesDecision.size,
                partialDay: input.isPartialDay === true,
              })
            : isAdsetScope
              ? null
              : intelligence;

        const decisionObjectId = isAdsetScope ? normalizedSelectedAdsetId : campaignScope;
        const decisionObjectName = isAdsetScope
          ? (decisionRows[0]?.adsetName ?? normalizedSelectedAdsetId)
          : (decisionRows[0]?.campaignName ?? campaignScope);

        const tz = input.timezone || "America/Sao_Paulo";
        const currentCalendarDays = calendarDates.length;

        // Full real attribution pipeline for the decision engine's previous period (separated from Histórico tab!)
        const decisionPrevRowsSource =
          input.decisionPreviousPeriodMetaRows ?? input.previousPeriodMetaRows;
        const decisionPrevOrdersSource =
          input.decisionPreviousPeriodOrders ?? input.previousPeriodOrders ?? [];
        const decisionPrevRange = input.decisionPreviousPeriodRange ?? null;

        let previousSnapshot: import("./decision/temporal-comparison").PeriodMetricsSnapshot | null = null;
        if (decisionPrevRowsSource && decisionPrevRowsSource.length > 0) {
          const prevRowsScoped = decisionPrevRowsSource.filter(
            (r) =>
              r.campaignId === campaignScope &&
              (!isAdsetScope || r.adsetId === normalizedSelectedAdsetId),
          );
          if (prevRowsScoped.length > 0) {
            const prevRowDates = prevRowsScoped.map((r) => r.date).sort();
            const prevMinDate = decisionPrevRange?.since ?? prevRowDates[0];
            const prevMaxDate = decisionPrevRange?.until ?? prevRowDates[prevRowDates.length - 1];
            const prevCalendarDays = buildCalendarDates(prevMinDate, prevMaxDate).length;

            const prevReconciled = reconcileOrders(decisionPrevOrdersSource);
            const prevConsolidated = consolidateAndMatchCheckouts(
              prevReconciled,
              prevRowsScoped,
              7,
              input.organizationId ?? "org",
            );
            const prevMatchedCheckouts = prevConsolidated.filter(
              (c) =>
                c.date >= prevMinDate &&
                c.date <= prevMaxDate &&
                c.attributionState === "matched_entity" &&
                c.matchedCampaignId === campaignScope &&
                (!isAdsetScope || c.matchedAdsetId === normalizedSelectedAdsetId),
            );
            const prevSummary = computeAggregatedMetrics({
              rows: prevRowsScoped,
              exactCheckouts: prevMatchedCheckouts,
              unattributedCheckouts: [],
            });
            const prevObsGross =
              prevSummary.exactCheckoutsApproved > 0
                ? prevSummary.exactGrossRevenue / prevSummary.exactCheckoutsApproved
                : null;
            const prevObsNet =
              prevSummary.exactCheckoutsApproved > 0
                ? prevSummary.exactNetRevenue / prevSummary.exactCheckoutsApproved
                : null;
            const prevEconomics = computeProductEconomics(
              profile,
              prevSummary.spend,
              prevSummary.exactNetRevenue,
              prevSummary.exactCheckoutsApproved,
              prevObsGross,
              prevObsNet,
            );
            const prevCurrencies = Array.from(
              new Set(
                prevRowsScoped
                  .map((r) => r.currency)
                  .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
                  .map((c) => c.trim().toUpperCase()),
              ),
            );

            previousSnapshot = {
              label: `${prevMinDate} a ${prevMaxDate}`,
              days: prevCalendarDays,
              isComplete: true,
              timezone: tz,
              objectId: decisionObjectId,
              currency: prevCurrencies.length === 1 ? prevCurrencies[0] : null,
              spend: prevSummary.spend,
              purchases: prevSummary.exactCheckoutsApproved,
              cpa:
                prevSummary.exactCheckoutsApproved > 0
                  ? prevSummary.spend / prevSummary.exactCheckoutsApproved
                  : null,
              roas:
                prevSummary.spend > 0
                  ? prevSummary.exactNetRevenue / prevSummary.spend
                  : null,
              profit: prevEconomics.contributionResult,
            };
          }
        }

        // Never apply an adset's metrics to a CBO campaign budget (or vice-versa).
        const parentHasCboBudget =
          Number(input.decisionBudget?.parentCampaign?.dailyBudgetMinor ?? 0) > 0 ||
          Number(input.decisionBudget?.parentCampaign?.lifetimeBudgetMinor ?? 0) > 0;
        const budgetForScope =
          isAdsetScope && (input.decisionBudget?.objectType === "campaign" || parentHasCboBudget)
            ? null
            : (input.decisionBudget ?? null);

        return evaluateCampaignDecision({
          campaignLinkedToOffer: Boolean(
            (profile.id || profile.benchmarks.lowTicket) &&
              (!isAdsetScope || decisionRows.length > 0),
          ),
          level: decisionLevel,
          objectId: decisionObjectId,
          objectName: decisionObjectName,
          analysis: decisionIntelligence,
          summary: decisionSummary,
          profile,
          economics: decisionEconomics,
          commercialConfirmed: commercialIntegrationHealthy,
          historicalGap: !!historicalGapWarning,
          duplicateLevel,
          mediaCurrencies,
          deliveryDays: isAdsetScope ? deliveryDatesDecision.size : deliveryDatesSet.size,
          currentPeriodCalendarDays: currentCalendarDays,
          partialDay: input.isPartialDay === true,
          periodLabel: `${input.since} a ${input.until} (${currentCalendarDays}d)`,
          timezone: tz,
          nowIso: input.nowIso ?? null,
          budget: budgetForScope,
          lastBudgetChangeAt: input.lastBudgetChangeAt ?? null,
          cooldownHistoryConfirmed: input.cooldownHistoryConfirmed ?? false,
          previousSnapshot,
          refundsCount: decisionExactCheckouts.filter((c) => c.status === "refunded").length,
          chargebacksCount: decisionExactCheckouts.filter((c) => c.status === "chargeback").length,
        });
      })()
    : null;

  return {
    engineVersion: ENGINE_VERSION,
    generatedAt: new Date().toISOString(),
    since: input.since,
    until: input.until,
    preset: input.preset,
    deliveryDaysCount: deliveryDatesSet.size,
    calendarDaysCount: calendarDates.length,
    dashboardId: input.dashboardId,
    dashboardName: input.dashboardName,
    attributionView: input.attributionView,
    profile,
    economics,
    summary,
    funnel,
    dailySeries,
    stages,
    priorityFinding,
    secondaryActions,
    allFindings: sortedFindings,
    hierarchy,
    unattributedCheckouts,
    telemetrySummary,
    hypotheses,
    hotmartHealth: input.hotmartHealth,
    dataQuality: {
      hasAnyMetaDelivery: summary.impressions > 0 || summary.spend > 0,
      hasAnyOrders:
        summary.commercialCheckoutsApproved > 0 ||
        summary.commercialPendingPixCount > 0 ||
        summary.exactRefundsCount > 0,
      metaLastSyncAt: input.metaLastSyncAt ?? null,
      outboundClicksAvailable: summary.outboundAvailability !== "missing",
      deduplicatedReachAvailable: summary.reachDeduplicated !== null,
      commercialCoverageStart: profile.commercialCoverageStart ?? null,
      historicalGapWarning,
      attributionGapPct:
        summary.commercialCheckoutsApproved > 0
          ? roundDecimal(
              (summary.unattributedCheckoutsApproved / summary.commercialCheckoutsApproved) * 100,
              1,
            )
          : null,
      overallTrustLabel,
      trustReasons,
    },
    v2,
    intelligence,
    decision,
  };
}


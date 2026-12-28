import type { CampaignIntelligence } from "../intelligence";
import type {
  AggregatedMetrics,
  ProductFinancialEconomics,
  ProductFinancialProfileInput,
} from "../types";
import { safeRatio } from "../math";
import { resolveDecisionSettings, type DecisionSettings } from "./decision-config";
import { identifyBottlenecks, type BottleneckFinding } from "./bottlenecks";
import {
  buildBudgetSuggestion,
  isSupportedIsoCurrency,
  type BudgetSuggestionResult,
  type DecisionBudgetInput,
} from "./budget-suggestion";
import {
  buildTemporalComparison,
  type PeriodMetricsSnapshot,
  type TemporalComparisonResult,
  type TemporalPeriodKey,
} from "./temporal-comparison";

export type DecisionCode =
  | "ESCALAR"
  | "MANTER"
  | "AGUARDAR DADOS"
  | "OTIMIZAR"
  | "CONSIDERAR PAUSA"
  | "DADOS INSUFICIENTES";

export type DecisionConfidence = "alta" | "media" | "baixa";
export type CooldownStatus = "unknown" | "active" | "satisfied";

export type DecisionMetricEvidence = {
  label: string;
  observed: string;
  target: string;
  status: "ok" | "attention" | "critical" | "missing";
};

export type DecisionResult = {
  decision: DecisionCode;
  level?: "campaign" | "adset" | "ad";
  analyzedObjectId?: string | null;
  analyzedObjectName?: string | null;
  confidence: DecisionConfidence;
  confidenceReason: string;
  priorityRule: string;
  rationale: string;
  suggestedAction: string;
  reassessConditions: string[];
  metricsUsed: DecisionMetricEvidence[];
  primaryBottleneck: BottleneckFinding | null;
  secondaryBottlenecks: BottleneckFinding[];
  budgetSuggestion: BudgetSuggestionResult;
  temporalComparison: TemporalComparisonResult;
  cooldownStatus: CooldownStatus;
  cooldownReason: string;
  dataOrigin: string;
  periodLabel: string;
  limitations: string[];
  /** Snapshot KPIs (CPA is strictly null when purchases === 0) */
  snapshot: {
    spend: number;
    purchases: number;
    cpa: number | null;
    roasNet: number | null;
    marginPct: number | null;
    estimatedProfit: number | null;
    grossRevenue: number;
    netRevenue: number;
    refundsCount: number;
    chargebacksCount: number;
  };
};

function fmtBrl(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `R$ ${v.toFixed(2).replace(".", ",")}`;
}
function fmtPct(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(1).replace(".", ",")}%`;
}
function fmtMult(v: number | null): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(2).replace(".", ",")}x`;
}

function evaluateCooldown(params: {
  cooldownHistoryConfirmed?: boolean;
  externalCooldownConfirmed?: boolean;
  lastBudgetChangeAt?: string | null;
  cooldownHours: number;
  nowMs: number;
}): { status: CooldownStatus; active: boolean; reason: string } {
  if (params.lastBudgetChangeAt) {
    const changedMs = Date.parse(params.lastBudgetChangeAt);
    if (!Number.isFinite(changedMs)) {
      return {
        status: "unknown",
        active: false,
        reason: "Data da última alteração de orçamento inválida; intervalo mínimo não confirmado.",
      };
    }
    const elapsedHours = (params.nowMs - changedMs) / 3_600_000;
    if (elapsedHours < 0) {
      return {
        status: "unknown",
        active: false,
        reason: "Data da última alteração está no futuro; intervalo mínimo não confirmado.",
      };
    }
    if (elapsedHours < params.cooldownHours) {
      const remaining = Math.ceil(params.cooldownHours - elapsedHours);
      return {
        status: "active",
        active: true,
        reason: `Última alteração há ${Math.floor(elapsedHours)}h. Aguarde aproximadamente ${remaining}h para cumprir o intervalo de ${params.cooldownHours}h.`,
      };
    }
    if (params.cooldownHistoryConfirmed === true && params.externalCooldownConfirmed === true) {
      return {
        status: "satisfied",
        active: false,
        reason: `Intervalo mínimo cumprido (última alteração há ${Math.floor(elapsedHours)}h ≥ ${params.cooldownHours}h).`,
      };
    }
    return {
      status: "unknown",
      active: false,
      reason: `Último registro interno há ${Math.floor(elapsedHours)}h, mas alterações feitas diretamente no Gerenciador de Anúncios da Meta podem não constar na RRBfy.`,
    };
  }

  if (params.cooldownHistoryConfirmed === true && params.externalCooldownConfirmed === true) {
    return {
      status: "satisfied",
      active: false,
      reason: `Nenhuma alteração recente registrada nos últimos ${params.cooldownHours}h.`,
    };
  }

  return {
    status: "unknown",
    active: false,
    reason:
      "Histórico externo de alterações na Meta não confirmado; o log interno da RRBfy não garante ausência de edições diretas no Gerenciador.",
  };
}

/**
 * Deterministic priority-ordered Decision Engine for Low Ticket campaigns.
 * NO generative AI, NO paid APIs, NO automatic Meta mutations.
 */
export function evaluateCampaignDecision(input: {
  campaignLinkedToOffer: boolean;
  level: "campaign" | "adset" | "ad";
  objectId?: string | null;
  objectName?: string | null;
  analysis: CampaignIntelligence | null;
  summary: AggregatedMetrics;
  profile: ProductFinancialProfileInput;
  economics: ProductFinancialEconomics;
  commercialConfirmed: boolean;
  historicalGap: boolean;
  duplicateLevel?: boolean;
  mediaCurrencies?: string[];
  deliveryDays: number;
  currentPeriodCalendarDays?: number;
  partialDay: boolean;
  periodKey?: TemporalPeriodKey;
  periodLabel?: string;
  timezone?: string;
  updatedAt?: string | null;
  nowIso?: string | null;
  cooldownHistoryConfirmed?: boolean;
  externalCooldownConfirmed?: boolean;
  lastBudgetChangeAt?: string | null;
  previousSnapshot?: PeriodMetricsSnapshot | null;
  budget?: DecisionBudgetInput | null;
  refundsCount?: number;
  chargebacksCount?: number;
  decisionSettingsOverride?: Partial<DecisionSettings>;
}): DecisionResult {
  const s = input.summary;
  const e = input.economics;
  const baseSettings = resolveDecisionSettings(input.profile);
  const settings: DecisionSettings = input.decisionSettingsOverride
    ? { ...baseSettings, ...input.decisionSettingsOverride }
    : baseSettings;

  const purchases = s.exactCheckoutsApproved;
  const cpa = safeRatio(s.spend, purchases); // strictly null when purchases === 0
  const roasNet = safeRatio(s.exactNetRevenue, s.spend);
  const marginPct = e.realizedMarginPct;
  const estimatedProfit = e.contributionResult;
  const refundsCount = input.refundsCount ?? 0;
  const chargebacksCount = input.chargebacksCount ?? 0;

  const nowMs =
    input.nowIso && Number.isFinite(Date.parse(input.nowIso))
      ? Date.parse(input.nowIso)
      : Date.now();
  const cooldown = evaluateCooldown({
    cooldownHistoryConfirmed: input.cooldownHistoryConfirmed,
    externalCooldownConfirmed: input.externalCooldownConfirmed,
    lastBudgetChangeAt: input.lastBudgetChangeAt,
    cooldownHours: settings.budgetChangeCooldownHours,
    nowMs,
  });

  const effectiveMaxCpa =
    settings.maxTolerableCpa !== null
      ? e.cpaTarget !== null
        ? Math.min(settings.maxTolerableCpa, e.cpaTarget)
        : settings.maxTolerableCpa
      : e.cpaTarget;

  const timezone = input.timezone || "America/Sao_Paulo";
  const periodLabel = input.periodLabel || "Período analisado";
  const dataOrigin =
    input.commercialConfirmed && !input.historicalGap
      ? "Meta Ads (mídia) + RRBfy (vendas aprovadas via UTM exata)"
      : "Meta Ads (mídia) · atribuição comercial parcial/não confirmada";

  const normalizedMediaCurrencies = Array.from(
    new Set(
      (input.mediaCurrencies ?? [])
        .map((c) => (typeof c === "string" ? c.trim().toUpperCase() : ""))
        .filter(Boolean),
    ),
  );
  const singleMediaCurrency =
    normalizedMediaCurrencies.length === 1 ? normalizedMediaCurrencies[0] : null;
  const expectedBudgetCurrency =
    normalizedMediaCurrencies.length === 1
      ? isSupportedIsoCurrency(normalizedMediaCurrencies[0])
      : null;

  const temporalComparison = buildTemporalComparison({
    periodKey: input.periodKey,
    comparisonWindowDays: settings.comparisonWindowDays,
    current: {
      label: periodLabel,
      days:
        typeof input.currentPeriodCalendarDays === "number" &&
        Number.isFinite(input.currentPeriodCalendarDays) &&
        input.currentPeriodCalendarDays >= 1
          ? Math.floor(input.currentPeriodCalendarDays)
          : Math.max(1, input.deliveryDays),
      isComplete: !input.partialDay,
      timezone,
      objectId: input.objectId ?? input.budget?.objectId ?? null,
      currency: expectedBudgetCurrency ?? input.budget?.currency ?? null,
      updatedAt: input.updatedAt ?? null,
      spend: s.spend,
      purchases,
      cpa,
      roas: roasNet,
      profit: estimatedProfit,
    },
    previous: input.previousSnapshot ?? null,
    lastBudgetChangeAt: input.lastBudgetChangeAt ?? null,
  });

  const limitations: string[] = [];
  if (input.partialDay) limitations.push("Dia em andamento: resultados podem mudar após fechamento.");
  if (temporalComparison.attributionLagWarning) {
    limitations.push(temporalComparison.attributionLagWarning);
  }
  if (cooldown.status === "unknown") {
    limitations.push(cooldown.reason);
  }
  if (input.analysis?.warnings?.length) {
    limitations.push(...input.analysis.warnings);
  }

  const metricsUsed: DecisionMetricEvidence[] = [
    {
      label: "Investimento",
      observed: fmtBrl(s.spend),
      target: `Limite s/ venda: ${fmtBrl(settings.noSaleSpendLimit)}`,
      status: s.spend >= settings.noSaleSpendLimit && purchases === 0 ? "critical" : "ok",
    },
    {
      label: "Vendas aprovadas",
      observed: String(purchases),
      target: `Mín. escala: ${settings.minSalesToScale}`,
      status: purchases >= settings.minSalesToScale ? "ok" : purchases > 0 ? "attention" : "critical",
    },
    {
      label: "CPA",
      observed: cpa === null ? "Sem vendas" : fmtBrl(cpa),
      target: effectiveMaxCpa !== null ? `≤ ${fmtBrl(effectiveMaxCpa)}` : "Não configurado",
      status:
        cpa === null
          ? "missing"
          : effectiveMaxCpa === null
            ? "missing"
            : cpa <= effectiveMaxCpa
              ? "ok"
              : e.cpaBreakEven !== null && cpa > e.cpaBreakEven
                ? "critical"
                : "attention",
    },
    {
      label: "ROAS líquido",
      observed: fmtMult(roasNet),
      target: `≥ ${fmtMult(settings.minRoas)}`,
      status:
        roasNet === null
          ? "missing"
          : roasNet >= settings.minRoas
            ? "ok"
            : e.roasBreakEven !== null && roasNet < e.roasBreakEven
              ? "critical"
              : "attention",
    },
    {
      label: "Margem líquida",
      observed: fmtPct(marginPct),
      target: `≥ ${fmtPct(settings.minProfitMarginPct)}`,
      status:
        marginPct === null
          ? "missing"
          : marginPct >= settings.minProfitMarginPct
            ? "ok"
            : marginPct < 0
              ? "critical"
              : "attention",
    },
  ];

  const { primary: primaryBottleneck, secondary: secondaryBottlenecks } = input.analysis
    ? identifyBottlenecks(input.analysis.metrics)
    : { primary: null, secondary: [] };

  const snapshot = {
    spend: s.spend,
    purchases,
    cpa,
    roasNet,
    marginPct,
    estimatedProfit,
    grossRevenue: s.exactGrossRevenue,
    netRevenue: s.exactNetRevenue,
    refundsCount,
    chargebacksCount,
  };

  const makeResult = (
    decision: DecisionCode,
    confidence: DecisionConfidence,
    confidenceReason: string,
    priorityRule: string,
    rationale: string,
    suggestedAction: string,
    reassessConditions: string[],
    budgetAction: "increase" | "decrease" | "hold" | "none",
    budgetPct = 0,
  ): DecisionResult => ({
    decision,
    level: input.level,
    analyzedObjectId: input.objectId ?? input.budget?.objectId ?? null,
    analyzedObjectName: input.objectName ?? input.budget?.objectName ?? null,
    confidence,
    confidenceReason,
    priorityRule,
    rationale,
    suggestedAction,
    reassessConditions,
    metricsUsed,
    primaryBottleneck,
    secondaryBottlenecks,
    budgetSuggestion: buildBudgetSuggestion({
      budget: input.budget,
      action: budgetAction,
      adjustmentPct: budgetPct,
      expectedCurrency: expectedBudgetCurrency,
      cooldownActive: cooldown.active,
      cooldownHours: settings.budgetChangeCooldownHours,
    }),
    temporalComparison,
    cooldownStatus: cooldown.status,
    cooldownReason: cooldown.reason,
    dataOrigin,
    periodLabel,
    limitations: Array.from(new Set(limitations)),
    snapshot,
  });

  // ── 1. DADOS INSUFICIENTES ────────────────────────────────────────────────
  if (!input.campaignLinkedToOffer || !input.analysis) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      "Falta vínculo válido entre campanha e oferta ou configuração financeira básica.",
      "1. Integridade de configuração e associação",
      "Não é possível emitir uma recomendação confiável sem associar esta campanha a uma oferta com dados financeiros válidos.",
      "Configure a oferta (preço, receita líquida e custos) e selecione a fonte de vendas vinculadas por UTM exata.",
      ["Após vincular a oferta e confirmar os parâmetros financeiros."],
      "none",
    );
  }

  if (input.duplicateLevel) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      "Foram detectados registros agregados e detalhados no mesmo dia (risco de soma duplicada).",
      "1. Integridade dos dados de mídia",
      "A soma do período contém mistura de granularidades e não pode ser usada para decisões financeiras.",
      "Re-sincronize os dados da Meta e certifique-se de analisar apenas um nível por vez.",
      ["Quando a duplicidade de granularidade for eliminada."],
      "none",
    );
  }

  if (normalizedMediaCurrencies.length > 1) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      `Foram detectadas múltiplas moedas no recorte (${normalizedMediaCurrencies.join(", ")}).`,
      "1. Validação da moeda",
      "Não é seguro calcular métricas financeiras ou recomendações misturando moedas diferentes sem conversão válida.",
      "Filtre uma única conta de anúncios / moeda por vez.",
      ["Após isolar o recorte em uma única moeda oficial."],
      "none",
    );
  }

  if (normalizedMediaCurrencies.length === 0 || !expectedBudgetCurrency) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      "Moeda da mídia não confirmada ou inválida no recorte analisado.",
      "1. Validação da moeda",
      "Sem confirmação da moeda oficial dos dados de mídia (incluindo quando os campos de moeda estão nulos), recomendações financeiras conclusivas ficam bloqueadas.",
      "Sincronize os metadados da conta de anúncios na Meta para confirmar a moeda oficial antes de decidir.",
      ["Após confirmar a moeda oficial dos dados de mídia e da receita."],
      "none",
    );
  }

  const budgetCur = input.budget?.currency;
  if (budgetCur && !isSupportedIsoCurrency(budgetCur)) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      "Moeda oficial da conta de anúncios desconhecida ou inválida.",
      "1. Validação da moeda",
      "Sem confirmação da moeda oficial da conta, comparações monetárias e sugestões de orçamento ficam bloqueadas.",
      "Consulte e sincronize os metadados da conta de anúncios na Meta antes de decidir.",
      ["Após confirmar a moeda oficial da conta."],
      "none",
    );
  }

  if (
    singleMediaCurrency &&
    budgetCur &&
    isSupportedIsoCurrency(budgetCur) &&
    isSupportedIsoCurrency(singleMediaCurrency) &&
    singleMediaCurrency !== budgetCur.trim().toUpperCase()
  ) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      `Moeda da mídia (${singleMediaCurrency}) diverge da moeda oficial do orçamento (${budgetCur}).`,
      "1. Compatibilidade de moedas",
      "Recomendações financeiras ficam bloqueadas quando os dados de mídia e o orçamento usam moedas incompatíveis.",
      "Sincronize os metadados da conta para alinhar a moeda.",
      ["Após alinhar a moeda da conta e dos dados de mídia."],
      "none",
    );
  }

  if (!input.commercialConfirmed || input.historicalGap) {
    return makeResult(
      "DADOS INSUFICIENTES",
      "baixa",
      "Cobertura comercial ou atribuição de vendas não confirmada integralmente.",
      "1. Qualidade da atribuição comercial",
      "Há divergência ou lacuna na atribuição de vendas (UTMs/webhooks). Não concluímos falta de vendas quando a atribuição não está confiável.",
      "Valide os webhooks da plataforma de checkout e a propagação de UTMs antes de pausar ou escalar.",
      ["Após confirmar 100% da cobertura comercial no período."],
      "none",
    );
  }

  // ── 2. CONSIDERAR PAUSA (separa inviabilidade estrutural de prejuízo observado) ─
  const netBeforeAdsIsNegativeOrZero =
    e.cpaBreakEven === null || e.cpaBreakEven <= 0;
  const isObservedOperationalLoss =
    estimatedProfit !== null && estimatedProfit < 0 && purchases > 0;

  if (e.isUnviable && netBeforeAdsIsNegativeOrZero) {
    return makeResult(
      "CONSIDERAR PAUSA",
      "alta",
      "Inviabilidade estrutural: custos e taxas superam ou igualam a receita líquida por venda antes mesmo da mídia.",
      "2. Inviabilidade financeira estrutural",
      e.unviableReason ||
        "Os custos e taxas configurados superam ou igualam a receita média por venda. Mesmo com tráfego barato, a operação não gera lucro.",
      "Considere pausar os gastos e revisar preço, ticket médio, order bump, taxas e custos antes de continuar anunciando.",
      ["Somente após ajustar a estrutura financeira e confirmar CPA de equilíbrio positivo."],
      "decrease",
      settings.reduceDecreasePct,
    );
  }

  // Target margin unviable ONLY in config (while net before ads is positive) — do NOT confuse with observed operational loss!
  if (e.isUnviable && !isObservedOperationalLoss) {
    return makeResult(
      "OTIMIZAR",
      "media",
      "A receita líquida é positiva, porém a margem desejada configurada não deixa espaço suficiente para mídia.",
      "2. Meta de margem inviável (sem prejuízo observado confirmado)",
      "A configuração da meta de margem está incompatível com os custos informados. Isso não comprova prejuízo operacional real — revise a meta de margem ou os custos.",
      "Ajuste a margem desejada, revise custos ou aumente o ticket médio antes de pausar ou escalar.",
      ["Após recalibrar a configuração financeira e confirmar CPA alvo positivo."],
      "hold",
    );
  }

  const reachedNoSaleLimit =
    purchases === 0 &&
    s.spend >= settings.noSaleSpendLimit &&
    s.impressions >= settings.minImpressions &&
    !input.partialDay;

  if (reachedNoSaleLimit) {
    return makeResult(
      "CONSIDERAR PAUSA",
      "media",
      `Gasto atingiu ${fmtBrl(s.spend)} (acima do limite de teste ${fmtBrl(settings.noSaleSpendLimit)}) sem nenhuma compra aprovada com atribuição confirmada.`,
      "2. Limite de gasto sem vendas",
      `A campanha consumiu ${fmtBrl(s.spend)} sem registrar vendas aprovadas. A atribuição comercial está confirmada para este recorte.`,
      "Considere pausar este teste e revisar criativo, promessa da página e checkout antes de reinvestir.",
      ["Reavaliar apenas após criar nova hipótese de criativo/oferta."],
      "none",
    );
  }

  const hasSampleForFinancial =
    s.impressions >= settings.minImpressions &&
    s.linkClicks >= settings.minClicks &&
    input.deliveryDays >= settings.minAnalysisDays &&
    !input.partialDay;

  const isConfirmedLoss =
    hasSampleForFinancial &&
    purchases >= 3 &&
    e.cpaBreakEven !== null &&
    cpa !== null &&
    cpa > e.cpaBreakEven * 1.15 &&
    e.roasBreakEven !== null &&
    roasNet !== null &&
    roasNet < e.roasBreakEven;

  if (isConfirmedLoss) {
    return makeResult(
      "CONSIDERAR PAUSA",
      "media",
      `Prejuízo operacional observado: CPA (${fmtBrl(cpa)}) acima do equilíbrio (${fmtBrl(e.cpaBreakEven)}) e ROAS (${fmtMult(roasNet)}) abaixo do equilíbrio (${fmtMult(e.roasBreakEven)}).`,
      "2. Prejuízo operacional confirmado com amostra",
      `A campanha está operando em prejuízo financeiro comprovado após ${input.deliveryDays} dias e ${purchases} compras aprovadas.`,
      "Considere pausar ou reduzir verba imediatamente enquanto investiga o principal gargalo apontado.",
      ["Reavaliar após correção do gargalo e nova rodada controlada de testes."],
      "decrease",
      settings.reduceDecreasePct,
    );
  }

  // ── 3. AGUARDAR DADOS ─────────────────────────────────────────────────────
  const missingSamples: string[] = [];
  if (s.impressions < settings.minImpressions) {
    missingSamples.push(`impressões (${s.impressions}/${settings.minImpressions})`);
  }
  if (s.linkClicks < settings.minClicks) {
    missingSamples.push(`cliques (${s.linkClicks}/${settings.minClicks})`);
  }
  if (input.deliveryDays < settings.minAnalysisDays) {
    missingSamples.push(`dias (${input.deliveryDays}/${settings.minAnalysisDays})`);
  }
  if (input.partialDay) {
    missingSamples.push("fechamento do dia atual");
  }

  if (missingSamples.length > 0 && !(purchases === 0 && s.spend >= settings.noSaleSpendLimit)) {
    return makeResult(
      "AGUARDAR DADOS",
      "baixa",
      `Volume abaixo do mínimo configurado: ${missingSamples.join(", ")}.`,
      "3. Suficiência de amostra",
      "Ainda não há dados suficientes para classificar com segurança se a campanha deve escalar, otimizar ou pausar.",
      "Mantenha o monitoramento sem alterar o orçamento até atingir a amostra mínima configurada.",
      [
        `Atingir ao menos ${settings.minImpressions} impressões, ${settings.minClicks} cliques e ${settings.minAnalysisDays} dias de entrega.`,
      ],
      "hold",
    );
  }

  // ── 4. OTIMIZAR ───────────────────────────────────────────────────────────
  if (primaryBottleneck) {
    const isCriticalFinancial =
      primaryBottleneck.dimension === "financeiro" && primaryBottleneck.severity === "critical";
    return makeResult(
      "OTIMIZAR",
      primaryBottleneck.severity === "critical" ? "media" : "baixa",
      `Gargalo ${primaryBottleneck.severity === "critical" ? "crítico" : "de atenção"} identificado na etapa ${primaryBottleneck.stageLabel} (${primaryBottleneck.metricLabel}).`,
      "4. Otimização do principal gargalo",
      `Antes de escalar, investigue primeiro a etapa "${primaryBottleneck.stageLabel}" (${primaryBottleneck.metricLabel}): ${primaryBottleneck.observedReason} ${primaryBottleneck.hypothesis}`,
      primaryBottleneck.howToInvestigate,
      [
        "Altere apenas uma variável por vez e reavalie após nova janela equivalente.",
        `Aguarde ao menos ${settings.budgetChangeCooldownHours}h entre eventuais ajustes de orçamento.`,
      ],
      isCriticalFinancial ? "decrease" : "hold",
      isCriticalFinancial ? settings.reduceDecreasePct : 0,
    );
  }

  // ── 5. ESCALAR (com verificação de consistência temporal e cooldown!) ─────
  const cpaOk =
    cpa !== null && effectiveMaxCpa !== null && cpa <= effectiveMaxCpa;
  const roasOk =
    roasNet !== null &&
    roasNet >= settings.minRoas &&
    (e.roasBreakEven === null || roasNet >= e.roasBreakEven);
  const marginOk =
    marginPct !== null && marginPct >= settings.minProfitMarginPct;
  const volumeScaleOk =
    purchases >= settings.minSalesToScale &&
    s.lpv >= settings.minVisits &&
    s.ic >= settings.minCheckouts &&
    input.deliveryDays >= settings.minAnalysisDays;
  const noHeavyRefunds =
    purchases === 0 || (refundsCount + chargebacksCount) / purchases < 0.15;

  const cpaDelta = temporalComparison.comparable
    ? temporalComparison.deltas.find((d) => d.metric === "CPA")?.pctDiff ?? null
    : null;
  const roasDelta = temporalComparison.comparable
    ? temporalComparison.deltas.find((d) => d.metric === "ROAS líquido")?.pctDiff ?? null
    : null;
  const temporalDeteriorating =
    (cpaDelta !== null && cpaDelta > 25) || (roasDelta !== null && roasDelta < -25);

  if (cpaOk && roasOk && marginOk && volumeScaleOk && noHeavyRefunds) {
    if (cooldown.active) {
      return makeResult(
        "MANTER",
        "media",
        "Indicadores permitem escala, porém o intervalo mínimo entre alterações de orçamento ainda não foi cumprido.",
        "5. Bloqueio de escala por cooldown",
        `Os resultados estão saudáveis, mas houve alteração recente de orçamento. ${cooldown.reason}`,
        "Mantenha o orçamento atual até encerrar o intervalo recomendado antes de escalar.",
        [cooldown.reason],
        "hold",
      );
    }

    if (temporalDeteriorating) {
      return makeResult(
        "MANTER",
        "media",
        "Médias agregadas dentro da meta, mas a comparação temporal indica deterioração recente de CPA ou ROAS.",
        "5. Bloqueio de escala por inconsistência temporal",
        `Embora os números agregados estejam positivos, houve piora recente frente ao período anterior (CPA ${cpaDelta !== null ? `+${cpaDelta}%` : "—"}, ROAS ${roasDelta !== null ? `${roasDelta}%` : "—"}).`,
        "Mantenha o orçamento atual e confirme estabilização na próxima janela antes de escalar.",
        ["Confirmar estabilidade de CPA e ROAS na próxima janela comparativa."],
        "hold",
      );
    }

    if (!temporalComparison.comparable || cooldown.status === "unknown") {
      const missingChecks: string[] = [];
      if (!temporalComparison.comparable) {
        missingChecks.push(
          temporalComparison.reasonIfUnavailable ||
            "comparação temporal com período anterior equivalente",
        );
      }
      if (cooldown.status === "unknown") {
        missingChecks.push(
          "confirmação de que não houve alteração de orçamento no Gerenciador de Anúncios da Meta dentro do intervalo mínimo",
        );
      }
      return makeResult(
        "MANTER",
        "media",
        "Indicadores atuais estão saudáveis, mas faltam verificações históricas para recomendar escala com segurança.",
        "5. Postura conservadora antes de escalar",
        `Os resultados estão dentro das metas financeiras, porém mantemos recomendação conservadora (MANTER) até confirmar: ${missingChecks.join("; ")}.`,
        "Mantenha o orçamento atual e confirme manualmente os itens pendentes antes de escalar.",
        missingChecks,
        "hold",
      );
    }

    return makeResult(
      "ESCALAR",
      "alta",
      `Amostra atingida (${purchases} vendas em ${input.deliveryDays} dias), CPA (${fmtBrl(cpa)}) dentro da meta (${fmtBrl(effectiveMaxCpa)}), ROAS líquido (${fmtMult(roasNet)}) ≥ ${fmtMult(settings.minRoas)} e margem (${fmtPct(marginPct)}) ≥ ${fmtPct(settings.minProfitMarginPct)}, com comparação temporal e cooldown confirmados.`,
      "5. Critérios combinados de escala",
      "A campanha apresenta viabilidade financeira comprovada, volume suficiente e ausência de gargalos críticos ou problemas de atribuição.",
      `Considere um aumento gradual de orçamento (${settings.scaleIncreasePct}%) apenas no nível responsável (CBO ou ABO), respeitando o intervalo de ${settings.budgetChangeCooldownHours}h.`,
      [
        `Monitorar CPA e ROAS líquido após ${settings.budgetChangeCooldownHours}h.`,
        "Interromper nova escala se o CPA ultrapassar o teto financeiro ou a margem cair abaixo da meta.",
      ],
      "increase",
      settings.scaleIncreasePct,
    );
  }

  // ── 6. MANTER ─────────────────────────────────────────────────────────────
  return makeResult(
    "MANTER",
    "media",
    "Desempenho dentro da viabilidade ou estável, mas sem todos os critérios acumulados para escala.",
    "6. Estabilidade / observação",
    "A campanha não apresenta prejuízo nem gargalo crítico imediato, porém ainda falta volume de vendas para escala ou margem de segurança adicional.",
    "Mantenha o orçamento atual e acompanhe a consistência nos próximos dias antes de escalar.",
    [
      `Confirmar pelo menos ${settings.minSalesToScale} compras aprovadas, ROAS líquido ≥ ${fmtMult(settings.minRoas)} e margem ≥ ${fmtPct(settings.minProfitMarginPct)}.`,
    ],
    "hold",
  );
}

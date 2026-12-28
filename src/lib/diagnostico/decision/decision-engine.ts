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

export type DecisionMetricEvidence = {
  label: string;
  observed: string;
  target: string;
  status: "ok" | "attention" | "critical" | "missing";
};

export type DecisionResult = {
  decision: DecisionCode;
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

/**
 * Deterministic priority-ordered Decision Engine for Low Ticket campaigns.
 * NO generative AI, NO paid APIs, NO automatic Meta mutations.
 *
 * Priority order:
 * 1. DADOS INSUFICIENTES (missing config, broken attribution, duplicate level, unknown currency)
 * 2. CONSIDERAR PAUSA (unviable economics, spend >= noSaleSpendLimit with 0 confirmed sales, or sustained loss)
 * 3. AGUARDAR DADOS (partial day, insufficient sample or delivery days)
 * 4. OTIMIZAR (critical/attention bottleneck in creative/traffic, page, or checkout)
 * 5. ESCALAR (all viability, sample, consistency, and data-quality criteria satisfied)
 * 6. MANTER (satisfactory performance without full evidence to justify scaling)
 */
export function evaluateCampaignDecision(input: {
  campaignLinkedToOffer: boolean;
  level: "campaign" | "adset" | "ad";
  analysis: CampaignIntelligence | null;
  summary: AggregatedMetrics;
  profile: ProductFinancialProfileInput;
  economics: ProductFinancialEconomics;
  commercialConfirmed: boolean;
  historicalGap: boolean;
  duplicateLevel?: boolean;
  deliveryDays: number;
  partialDay: boolean;
  periodKey?: TemporalPeriodKey;
  periodLabel?: string;
  timezone?: string;
  updatedAt?: string | null;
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

  const temporalComparison = buildTemporalComparison({
    periodKey: input.periodKey,
    current: {
      label: periodLabel,
      days: Math.max(1, input.deliveryDays),
      isComplete: !input.partialDay,
      timezone,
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
      cooldownActive: false,
      cooldownHours: settings.budgetChangeCooldownHours,
    }),
    temporalComparison,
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

  const hasCurrencyMismatch =
    Boolean(input.budget?.currency) &&
    !/^[A-Z]{3}$/i.test(String(input.budget?.currency ?? "").trim());
  if (hasCurrencyMismatch) {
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

  // ── 2. CONSIDERAR PAUSA ───────────────────────────────────────────────────
  if (e.isUnviable) {
    return makeResult(
      "CONSIDERAR PAUSA",
      "alta",
      "Inviabilidade comprovada matematicamente pela relação entre receita e custos configurados.",
      "2. Inviabilidade financeira estrutural",
      e.unviableReason ||
        "Os custos e taxas configurados superam ou igualam a receita média por venda. Mesmo com tráfego barato, a operação não gera lucro.",
      "Considere pausar os gastos e revisar preço, ticket médio, order bump, taxas e custos antes de continuar anunciando.",
      ["Somente após ajustar a estrutura financeira e confirmar CPA de equilíbrio positivo."],
      "decrease",
      settings.reduceDecreasePct,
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
      `CPA (${fmtBrl(cpa)}) está acima do ponto de equilíbrio (${fmtBrl(e.cpaBreakEven)}) e ROAS (${fmtMult(roasNet)}) abaixo do equilíbrio (${fmtMult(e.roasBreakEven)}) com amostra mínima atingida.`,
      "2. Prejuízo confirmado com amostra",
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

  // ── 5. ESCALAR ────────────────────────────────────────────────────────────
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

  if (cpaOk && roasOk && marginOk && volumeScaleOk && noHeavyRefunds) {
    return makeResult(
      "ESCALAR",
      "alta",
      `Amostra atingida (${purchases} vendas em ${input.deliveryDays} dias), CPA (${fmtBrl(cpa)}) dentro da meta financeira (${fmtBrl(effectiveMaxCpa)}), ROAS líquido (${fmtMult(roasNet)}) ≥ ${fmtMult(settings.minRoas)} e margem (${fmtPct(marginPct)}) ≥ ${fmtPct(settings.minProfitMarginPct)}.`,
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

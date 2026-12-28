"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/card";
import type { DecisionCode, DecisionResult } from "@/lib/diagnostico/decision/decision-engine";
import { formatIntelligenceValue } from "@/lib/diagnostico/intelligence";
import { cn } from "@/lib/utils";

const DECISION_STYLE: Record<
  DecisionCode,
  { tone: "positive" | "warning" | "negative" | "neutral" | "lilac" | "primary"; border: string }
> = {
  ESCALAR: { tone: "positive", border: "border-positive/40" },
  MANTER: { tone: "primary", border: "border-primary/35" },
  "AGUARDAR DADOS": { tone: "lilac", border: "border-chart-lilac/35" },
  OTIMIZAR: { tone: "warning", border: "border-chart-amber/40" },
  "CONSIDERAR PAUSA": { tone: "negative", border: "border-negative/40" },
  "DADOS INSUFICIENTES": { tone: "neutral", border: "border-line" },
};

const CONFIDENCE_LABEL = {
  alta: "Confiança alta",
  media: "Confiança média",
  baixa: "Confiança baixa",
} as const;

export function DiagnosticoDecisionCard({
  decision,
  campaignName,
  offerName,
  statusLabel,
  levelLabel,
}: {
  decision: DecisionResult;
  campaignName: string;
  offerName: string;
  statusLabel?: string;
  levelLabel?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const style = DECISION_STYLE[decision.decision];
  const s = decision.snapshot;
  const b = decision.budgetSuggestion;

  return (
    <Card className={cn("space-y-3 border p-3.5 sm:p-4", style.border)}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={style.tone} className="px-2 py-0.5 text-xs font-semibold">
              {decision.decision}
            </Badge>
            <Badge tone="neutral">{CONFIDENCE_LABEL[decision.confidence]}</Badge>
            {levelLabel && <Badge tone="neutral">{levelLabel}</Badge>}
            {statusLabel && <Badge tone="neutral">{statusLabel}</Badge>}
          </div>
          <h3 className="break-words text-sm font-semibold text-fg">{campaignName}</h3>
          <p className="break-words text-[11px] text-muted">
            Oferta: <strong className="text-fg/90">{offerName}</strong> · {decision.periodLabel}
          </p>
        </div>

        {b.strategy !== "unknown" && (
          <div className="shrink-0 rounded-lg border border-line bg-app/70 px-2.5 py-1.5 text-right text-[11px]">
            <p className="font-semibold text-fg">{b.strategy}</p>
            <p className="text-[10px] text-muted">
              {b.budgetPeriod === "lifetime"
                ? "Vitalício"
                : b.budgetPeriod === "daily"
                  ? "Diário"
                  : "Orçamento"}
              {b.formattedCurrent !== "—" ? ` · ${b.formattedCurrent}` : ""}
            </p>
          </div>
        )}
      </div>

      {/* Main Rationale */}
      <div className="space-y-1.5 rounded-xl border border-line/70 bg-app/60 p-3 text-xs leading-relaxed">
        <p className="text-fg">{decision.rationale}</p>
        <p className="flex items-start gap-1.5 text-[11px] text-muted">
          <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-primary" />
          <span>
            <strong className="text-fg">Ação sugerida:</strong> {decision.suggestedAction}
          </span>
        </p>
      </div>

      {/* Key KPIs (2-col mobile, 5-col desktop) */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-lg border border-line/60 bg-elevated/35 px-2.5 py-2">
          <p className="text-[10px] text-muted uppercase">Investimento</p>
          <p className="metric mt-0.5 text-xs font-semibold text-fg">
            {formatIntelligenceValue(s.spend, "brl")}
          </p>
        </div>
        <div className="rounded-lg border border-line/60 bg-elevated/35 px-2.5 py-2">
          <p className="text-[10px] text-muted uppercase">Vendas aprov.</p>
          <p className="metric mt-0.5 text-xs font-semibold text-fg">{s.purchases}</p>
        </div>
        <div className="rounded-lg border border-line/60 bg-elevated/35 px-2.5 py-2">
          <p className="text-[10px] text-muted uppercase">CPA</p>
          <p className="metric mt-0.5 text-xs font-semibold text-fg">
            {s.cpa === null ? "Sem vendas" : formatIntelligenceValue(s.cpa, "brl")}
          </p>
        </div>
        <div className="rounded-lg border border-line/60 bg-elevated/35 px-2.5 py-2">
          <p className="text-[10px] text-muted uppercase">ROAS líquido</p>
          <p className="metric mt-0.5 text-xs font-semibold text-fg">
            {formatIntelligenceValue(s.roasNet, "multiple")}
          </p>
        </div>
        <div className="col-span-2 rounded-lg border border-line/60 bg-elevated/35 px-2.5 py-2 sm:col-span-1">
          <p className="text-[10px] text-muted uppercase">Lucro est.</p>
          <p
            className={cn(
              "metric mt-0.5 text-xs font-semibold",
              s.estimatedProfit === null
                ? "text-fg"
                : s.estimatedProfit > 0
                  ? "text-positive-bright"
                  : s.estimatedProfit < 0
                    ? "text-negative"
                    : "text-fg",
            )}
          >
            {formatIntelligenceValue(s.estimatedProfit, "brl")}
          </p>
        </div>
      </div>

      {/* Read-only Budget Suggestion */}
      <div className="rounded-xl border border-line/70 bg-elevated/25 px-3 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-fg">Sugestão de orçamento (consultiva)</span>
          {b.available && b.absDiff !== null && b.absDiff !== 0 ? (
            <Badge tone={b.absDiff > 0 ? "positive" : "warning"}>
              {b.absDiff > 0 ? (
                <TrendingUp className="size-3" />
              ) : (
                <TrendingDown className="size-3" />
              )}
              {b.formattedCurrent} → {b.formattedSuggested} ({b.formattedDiff})
            </Badge>
          ) : b.available ? (
            <Badge tone="neutral">Manter: {b.formattedCurrent}</Badge>
          ) : (
            <Badge tone="neutral">Indisponível</Badge>
          )}
        </div>
        <p className="mt-1 text-[11px] text-muted">{b.reason}</p>
      </div>

      {/* Expandable explanation */}
      <div className="border-t border-line pt-2.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-primary hover:bg-elevated/50"
        >
          <span>Entender a recomendação</span>
          {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>

        {expanded && (
          <div className="mt-2.5 space-y-3 text-xs leading-relaxed">
            <div className="rounded-lg border border-line bg-app/50 p-3 text-[11px] text-muted">
              <p>
                <strong className="text-fg">Regra aplicada:</strong> {decision.priorityRule}
              </p>
              <p className="mt-1">
                <strong className="text-fg">Motivo da confiança:</strong>{" "}
                {decision.confidenceReason}
              </p>
              <p className="mt-1">
                <strong className="text-fg">Origem dos dados:</strong> {decision.dataOrigin}
              </p>
              <p className="mt-1">
                <strong className="text-fg">Intervalo entre ajustes (cooldown):</strong>{" "}
                <span className={decision.cooldownStatus === "active" ? "text-chart-amber" : decision.cooldownStatus === "satisfied" ? "text-positive-bright" : "text-muted"}>
                  {decision.cooldownReason}
                </span>
              </p>
              {decision.temporalComparison.comparisonWindowDays !== null && (
                <p className="mt-1">
                  <strong className="text-fg">Janela comparativa configurada:</strong>{" "}
                  {decision.temporalComparison.comparisonWindowDays} dias
                </p>
              )}
            </div>

            {/* Metrics used */}
            <div className="space-y-1.5">
              <h4 className="text-[11px] font-semibold tracking-wide text-muted uppercase">
                Métricas avaliadas vs. metas
              </h4>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {decision.metricsUsed.map((m) => (
                  <div
                    key={m.label}
                    className="flex items-center justify-between gap-2 rounded-lg border border-line/60 bg-app/40 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="text-muted">{m.label}</span>
                    <span className="metric text-right">
                      <strong className="text-fg">{m.observed}</strong>{" "}
                      <span className="text-muted/80">({m.target})</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottlenecks */}
            {(decision.primaryBottleneck || decision.secondaryBottlenecks.length > 0) && (
              <div className="space-y-1.5">
                <h4 className="text-[11px] font-semibold tracking-wide text-muted uppercase">
                  Gargalos identificados (hipóteses para investigação)
                </h4>
                {decision.primaryBottleneck && (
                  <div className="rounded-lg border border-chart-amber/35 bg-chart-amber/8 p-2.5 text-[11px]">
                    <p className="font-semibold text-chart-amber">
                      Principal: {decision.primaryBottleneck.stageLabel} ·{" "}
                      {decision.primaryBottleneck.metricLabel}
                    </p>
                    <p className="mt-0.5 text-fg/90">{decision.primaryBottleneck.hypothesis}</p>
                    <p className="mt-0.5 text-muted">
                      <strong>Como investigar:</strong> {decision.primaryBottleneck.howToInvestigate}
                    </p>
                  </div>
                )}
                {decision.secondaryBottlenecks.map((sb) => (
                  <div
                    key={sb.dimension + sb.metricId}
                    className="rounded-lg border border-line bg-app/40 p-2 text-[11px] text-muted"
                  >
                    <strong className="text-fg">
                      Secundário: {sb.stageLabel} · {sb.metricLabel}
                    </strong>{" "}
                    — {sb.observedReason}
                  </div>
                ))}
              </div>
            )}

            {/* Temporal comparison */}
            <div className="rounded-lg border border-line bg-app/40 p-2.5 text-[11px] text-muted">
              <p className="flex items-center gap-1.5 font-semibold text-fg">
                <Clock className="size-3.5 text-primary" />
                Comparação temporal ({decision.temporalComparison.timezone})
              </p>
              {decision.temporalComparison.comparable ? (
                <div className="mt-1.5 grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {decision.temporalComparison.deltas.map((d) => (
                    <div key={d.metric} className="flex items-center justify-between gap-2">
                      <span>{d.metric}:</span>
                      <span className="metric font-medium text-fg">
                        {d.pctDiff !== null
                          ? `${d.pctDiff > 0 ? "+" : ""}${d.pctDiff.toFixed(1).replace(".", ",")}%`
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-1">{decision.temporalComparison.reasonIfUnavailable}</p>
              )}
              {decision.temporalComparison.budgetChangeNote && (
                <p className="mt-1 text-chart-amber">{decision.temporalComparison.budgetChangeNote}</p>
              )}
            </div>

            {/* Reassessment conditions */}
            <div className="space-y-1 text-[11px] text-muted">
              <p className="font-semibold text-fg">Quando reavaliar:</p>
              <ul className="list-disc space-y-0.5 pl-4">
                {decision.reassessConditions.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </div>

            {decision.limitations.length > 0 && (
              <div className="rounded-lg border border-chart-amber/25 bg-chart-amber/5 p-2 text-[11px] text-chart-amber">
                <p className="flex items-center gap-1 font-semibold">
                  <AlertTriangle className="size-3.5" />
                  Limitações e avisos
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted">
                  {decision.limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </div>
            )}

            <p className="flex items-center gap-1.5 text-[10px] text-muted">
              <ShieldCheck className="size-3.5 text-positive" />
              Motor determinístico local. Nenhuma alteração é executada automaticamente na Meta.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}

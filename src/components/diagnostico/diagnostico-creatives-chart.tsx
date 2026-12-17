"use client";

import { useMemo, useState } from "react";
import { BarChart3, Info } from "lucide-react";
import { Badge, Card } from "@/components/ui/card";
import type { CreativeDiagnosticRow, V2TriageReferences } from "@/lib/diagnostico/v2";
import { cn, formatInteger } from "@/lib/utils";

export type ChartMetricKey =
  | "costPerVisit"
  | "cpm"
  | "ctrLink"
  | "cpcLink"
  | "checkouts"
  | "reportedPurchases"
  | "observedCpa"
  | "contributionResult";

const METRIC_OPTIONS: {
  key: ChartMetricKey;
  label: string;
  unit: "brl" | "pct" | "int";
  lowerIsBetter?: boolean;
}[] = [
  { key: "costPerVisit", label: "Custo por visita", unit: "brl", lowerIsBetter: true },
  { key: "cpm", label: "CPM", unit: "brl", lowerIsBetter: true },
  { key: "ctrLink", label: "CTR de link", unit: "pct", lowerIsBetter: false },
  { key: "cpcLink", label: "CPC de link", unit: "brl", lowerIsBetter: true },
  { key: "checkouts", label: "Checkouts", unit: "int", lowerIsBetter: false },
  { key: "reportedPurchases", label: "Compras", unit: "int", lowerIsBetter: false },
  { key: "observedCpa", label: "CPA", unit: "brl", lowerIsBetter: true },
  { key: "contributionResult", label: "Resultado", unit: "brl", lowerIsBetter: false },
];

function fmtValue(val: number, unit: "brl" | "pct" | "int"): string {
  if (unit === "brl") {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val);
  }
  if (unit === "pct") {
    return `${val.toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}%`;
  }
  return formatInteger(val);
}

export function DiagnosticoCreativesChart({
  creatives,
  references,
  cpaTarget,
  onSelectCreative,
}: {
  creatives: CreativeDiagnosticRow[];
  references: V2TriageReferences;
  cpaTarget: number | null;
  onSelectCreative: (creative: CreativeDiagnosticRow, triggerEl: HTMLElement | null) => void;
}) {
  const [metric, setMetric] = useState<ChartMetricKey>("costPerVisit");
  const meta = METRIC_OPTIONS.find((m) => m.key === metric) ?? METRIC_OPTIONS[0];

  const targetLine = useMemo(() => {
    if (metric === "costPerVisit") {
      return { value: references.costPerVisitHigh, label: `Ref. triagem ${fmtValue(references.costPerVisitHigh, "brl")}` };
    }
    if (metric === "cpm") {
      return { value: references.cpmHigh, label: `Ref. triagem ${fmtValue(references.cpmHigh, "brl")}` };
    }
    if (metric === "ctrLink") {
      return { value: references.ctrLinkLow, label: `Ref. triagem ${fmtValue(references.ctrLinkLow, "pct")}` };
    }
    if (metric === "cpcLink") {
      return { value: references.cpcLinkHigh, label: `Ref. triagem ${fmtValue(references.cpcLinkHigh, "brl")}` };
    }
    if (metric === "observedCpa") {
      if (cpaTarget !== null && cpaTarget > 0) {
        return { value: cpaTarget, label: `Meta CPA ${fmtValue(cpaTarget, "brl")}` };
      }
      return null;
    }
    return null;
  }, [metric, references, cpaTarget]);

  const rowsWithValues = useMemo(
    () =>
      creatives.map((c) => {
        const raw = c[metric];
        const value = raw !== null && raw !== undefined && Number.isFinite(raw) ? Number(raw) : null;
        return { creative: c, value };
      }),
    [creatives, metric],
  );

  const nonNullValues = rowsWithValues
    .map((r) => r.value)
    .filter((v): v is number => v !== null);

  const hasAnyNumeric = nonNullValues.length > 0;
  const maxAbs = useMemo(() => {
    if (!hasAnyNumeric) return 1;
    const vals = [...nonNullValues];
    if (targetLine && targetLine.value > 0) vals.push(targetLine.value);
    const maxPos = Math.max(0, ...vals.map((v) => Math.abs(v)));
    return maxPos > 0 ? maxPos * 1.1 : 1;
  }, [hasAnyNumeric, nonNullValues, targetLine]);

  if (creatives.length === 0) return null;

  const targetPct =
    targetLine && targetLine.value >= 0 && metric !== "contributionResult"
      ? Math.min(98, (targetLine.value / maxAbs) * 100)
      : null;

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="size-4 text-primary" />
          <h2 className="text-sm font-semibold text-fg">
            Comparativo entre criativos — {meta.label}
          </h2>
          {targetLine ? (
            <Badge tone="primary">{targetLine.label}</Badge>
          ) : metric === "observedCpa" && cpaTarget === null ? (
            <span className="text-[11px] text-muted">Sem meta de CPA comum definida</span>
          ) : null}
        </div>

        <label className="flex items-center gap-2 text-xs text-muted">
          <span>Indicador:</span>
          <select
            aria-label="Selecionar indicador do gráfico comparativo"
            value={metric}
            onChange={(e) => setMetric(e.target.value as ChartMetricKey)}
            className="select h-8 w-auto min-w-[160px] text-xs"
          >
            {METRIC_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {!hasAnyNumeric ? (
        <div className="flex items-start gap-2.5 p-5 text-xs text-muted">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" />
          <div>
            <p className="font-medium text-fg">
              Sem dados disponíveis para exibir barras de {meta.label}.
            </p>
            <p className="mt-0.5">
              Quando o dado não foi medido ou a fonte de vendas está indisponível, o gráfico
              não desenha barra zero artificial.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3 p-4">
          {rowsWithValues.map(({ creative, value }) => {
            const pct =
              value !== null
                ? Math.min(100, Math.max(value === 0 ? 0 : 2, (Math.abs(value) / maxAbs) * 100))
                : 0;
            const isWarning =
              value !== null &&
              targetLine &&
              ((meta.lowerIsBetter && value > targetLine.value) ||
                (!meta.lowerIsBetter && value < targetLine.value));
            const isNegativeResult = metric === "contributionResult" && value !== null && value < 0;

            return (
              <div key={creative.compositeKey} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={(e) => onSelectCreative(creative, e.currentTarget)}
                    className="truncate font-medium text-fg hover:text-primary hover:underline text-left"
                    title={creative.adName}
                  >
                    {creative.adName}
                  </button>
                  <span
                    className={cn(
                      "metric shrink-0 font-semibold",
                      value === null
                        ? "text-muted"
                        : isNegativeResult
                          ? "text-negative"
                          : metric === "contributionResult" && value > 0
                            ? "text-positive"
                            : isWarning
                              ? "text-chart-amber"
                              : "text-fg",
                    )}
                  >
                    {value !== null ? fmtValue(value, meta.unit) : "— (Sem dado)"}
                  </span>
                </div>

                <div className="relative h-5 w-full overflow-hidden rounded-md border border-line/60 bg-elevated/45">
                  {targetPct !== null && (
                    <div
                      className="pointer-events-none absolute top-0 bottom-0 z-10 w-px border-l border-dashed border-primary/80"
                      style={{ left: `${targetPct}%` }}
                      aria-hidden="true"
                    />
                  )}
                  {value === null ? (
                    <div className="flex h-full items-center px-2 text-[10px] text-muted">
                      Dado indisponível neste recorte (não plotado como zero)
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "h-full rounded-r-sm transition-all duration-300",
                        isNegativeResult
                          ? "bg-negative/75"
                          : metric === "contributionResult" && value > 0
                            ? "bg-positive/80"
                            : isWarning
                              ? "bg-chart-amber/80"
                              : "bg-primary/85",
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  )}
                </div>
              </div>
            );
          })}

          <div className="flex items-center justify-between border-t border-line/70 pt-2 text-[11px] text-muted">
            <span>Origem do eixo: 0</span>
            <span>
              {metric === "contributionResult"
                ? "Verde = positivo • Vermelho = negativo"
                : targetLine
                  ? `Linha tracejada = ${targetLine.label}`
                  : "Barras proporcionais a partir do zero"}
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

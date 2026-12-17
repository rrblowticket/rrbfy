"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarRange,
  FlaskConical,
  Plus,
  Table2,
  Trash2,
} from "lucide-react";
import { Badge, Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { roundHalfUp } from "@/lib/diagnostico/math";
import type {
  DailyTrendPoint,
  DiagnosticExperimentRow,
  DiagnosticTestRound,
} from "@/lib/diagnostico/types";
import type { PeriodComparisonSummary } from "@/lib/diagnostico/v2";
import { cn, formatCurrency, formatInteger } from "@/lib/utils";

type DailyMetricKey =
  | "spend"
  | "visits"
  | "cpm"
  | "ctrLink"
  | "cpcLink"
  | "purchases"
  | "netRevenue";

const DAILY_METRICS: {
  key: DailyMetricKey;
  label: string;
  unit: "brl" | "pct" | "int";
}[] = [
  { key: "spend", label: "Gasto em mídia (R$)", unit: "brl" },
  { key: "visits", label: "Visitas na página", unit: "int" },
  { key: "cpm", label: "CPM (R$)", unit: "brl" },
  { key: "ctrLink", label: "CTR de link (%)", unit: "pct" },
  { key: "cpcLink", label: "CPC de link (R$)", unit: "brl" },
  { key: "purchases", label: "Compras atribuídas", unit: "int" },
  { key: "netRevenue", label: "Receita líquida atribuída (R$)", unit: "brl" },
];

function extractDailyVal(d: DailyTrendPoint, key: DailyMetricKey): number | null {
  if (key === "spend") return d.spend;
  if (key === "visits") return d.lpv;
  if (key === "cpm") return d.impressions > 0 ? roundHalfUp((d.spend * 1000) / d.impressions, 2) : null;
  if (key === "ctrLink") return d.ctrLink;
  if (key === "cpcLink") return d.linkClicks > 0 ? roundHalfUp(d.spend / d.linkClicks, 2) : null;
  if (key === "purchases") return d.exactApprovedCheckouts;
  if (key === "netRevenue") return d.exactNetRevenue;
  return null;
}

function fmtDailyVal(val: number | null, unit: "brl" | "pct" | "int"): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (unit === "brl") {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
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

export function DiagnosticoHistoryTab({
  dailySeries,
  periodComparison,
  testRounds,
  experiments,
  dashboardId,
  commercialIntegrationHealthy,
  onOpenRoundsModal,
  onSelectRound,
}: {
  dailySeries: DailyTrendPoint[];
  periodComparison: PeriodComparisonSummary | null;
  testRounds: DiagnosticTestRound[];
  experiments: DiagnosticExperimentRow[];
  dashboardId: string | null;
  commercialIntegrationHealthy: boolean;
  onOpenRoundsModal: () => void;
  onSelectRound: (roundId: string) => void;
}) {
  const router = useRouter();
  const [metric, setMetric] = useState<DailyMetricKey>("spend");
  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [expOpen, setExpOpen] = useState(false);
  const [hypothesis, setHypothesis] = useState("");
  const [changeMade, setChangeMade] = useState("");
  const [savingExp, setSavingExp] = useState(false);

  const meta = DAILY_METRICS.find((m) => m.key === metric) ?? DAILY_METRICS[0];
  const points = useMemo(
    () =>
      dailySeries.map((d) => ({
        date: d.date,
        isGap: d.isDeliveryGap,
        value:
          (metric === "purchases" || metric === "netRevenue") && !commercialIntegrationHealthy
            ? null
            : extractDailyVal(d, metric),
      })),
    [dailySeries, metric, commercialIntegrationHealthy],
  );

  const maxVal = useMemo(() => {
    const nums = points.map((p) => p.value).filter((v): v is number => v !== null && v > 0);
    return nums.length > 0 ? Math.max(...nums) : 1;
  }, [points]);

  async function submitExperiment(e: React.FormEvent) {
    e.preventDefault();
    if (!hypothesis.trim()) return;
    setSavingExp(true);
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_experiment",
        dashboardId,
        hypothesis: hypothesis.trim(),
        changeMade: changeMade.trim() || null,
      }),
    }).catch(() => null);
    setSavingExp(false);
    setHypothesis("");
    setChangeMade("");
    setExpOpen(false);
    router.refresh();
  }

  async function updateExpStatus(
    id: string,
    outcomeStatus: DiagnosticExperimentRow["outcomeStatus"],
  ) {
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_experiment", id, outcomeStatus }),
    }).catch(() => null);
    router.refresh();
  }

  async function removeExp(id: string) {
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_experiment", id }),
    }).catch(() => null);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {/* 1. Comparação de períodos de igual duração */}
      {periodComparison && (
        <Card>
          <CardHeader
            title="Comparação de períodos equivalentes"
            description={`${periodComparison.currentLabel} (${periodComparison.daysCount} dia(s)) vs janela imediatamente anterior com mesma duração`}
            action={
              <Badge tone={periodComparison.coverageCompatible ? "positive" : "warning"}>
                <CalendarRange className="size-3" />{" "}
                {periodComparison.coverageCompatible ? "Mesma cobertura" : "Cobertura parcial"}
              </Badge>
            }
          />
          <div className="space-y-3 p-4 text-xs">
            {periodComparison.coverageWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-chart-amber/35 bg-chart-amber/10 p-3 text-fg">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-chart-amber" />
                <span>{periodComparison.coverageWarning}</span>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-line bg-elevated/35 p-3">
                <span className="text-[11px] text-muted">Gasto em mídia</span>
                <p className="metric mt-1 text-base font-bold text-fg">
                  {formatCurrency(periodComparison.currentSpend)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Anterior: {formatCurrency(periodComparison.previousSpend)}{" "}
                  {periodComparison.spendDeltaPct !== null
                    ? `(${periodComparison.spendDeltaPct > 0 ? "+" : ""}${periodComparison.spendDeltaPct}%)`
                    : ""}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-elevated/35 p-3">
                <span className="text-[11px] text-muted">Visitas na página</span>
                <p className="metric mt-1 text-base font-bold text-fg">
                  {formatInteger(periodComparison.currentVisits)}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Anterior: {formatInteger(periodComparison.previousVisits)}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-elevated/35 p-3">
                <span className="text-[11px] text-muted">Vendas atribuídas</span>
                <p className="metric mt-1 text-base font-bold text-fg">
                  {periodComparison.currentPurchases !== null
                    ? formatInteger(periodComparison.currentPurchases)
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Anterior:{" "}
                  {periodComparison.previousPurchases !== null
                    ? formatInteger(periodComparison.previousPurchases)
                    : "—"}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-elevated/35 p-3">
                <span className="text-[11px] text-muted">Receita líquida atribuída</span>
                <p className="metric mt-1 text-base font-bold text-fg">
                  {periodComparison.currentNetRevenue !== null
                    ? formatCurrency(periodComparison.currentNetRevenue)
                    : "—"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Anterior:{" "}
                  {periodComparison.previousNetRevenue !== null
                    ? formatCurrency(periodComparison.previousNetRevenue)
                    : "—"}
                </p>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 2. Evolução diária com unidade única */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">Evolução diária — {meta.label}</h2>
            <p className="text-[11px] text-muted">
              Um único tipo de grandeza por gráfico (sem misturar R$ e %). Dias sem entrega preservam o calendário.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Selecionar métrica diária"
              value={metric}
              onChange={(e) => setMetric(e.target.value as DailyMetricKey)}
              className="select h-8 w-auto text-xs"
            >
              {DAILY_METRICS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setViewMode((v) => (v === "chart" ? "table" : "chart"))}
            >
              <Table2 className="size-3.5" />
              {viewMode === "chart" ? "Ver tabela" : "Ver barras"}
            </Button>
          </div>
        </div>

        {points.length === 0 ? (
          <p className="p-5 text-xs text-muted">Sem dias disponíveis no intervalo selecionado.</p>
        ) : viewMode === "chart" ? (
          <div className="space-y-2 p-4 text-xs">
            {points.map((pt) => {
              const pct =
                pt.value !== null && pt.value > 0
                  ? Math.min(100, Math.max(2, (pt.value / maxVal) * 100))
                  : 0;
              return (
                <div key={pt.date} className="flex items-center gap-3">
                  <span className="metric w-24 shrink-0 text-[11px] text-muted">{pt.date}</span>
                  <div className="relative h-5 flex-1 overflow-hidden rounded border border-line/60 bg-elevated/40">
                    {pt.value !== null && pt.value > 0 && (
                      <div
                        className="h-full rounded-r-sm bg-primary/80"
                        style={{ width: `${pct}%` }}
                      />
                    )}
                    {pt.isGap && pt.value === 0 && (
                      <span className="px-2 text-[10px] leading-5 text-muted">
                        Sem entrega Meta
                      </span>
                    )}
                  </div>
                  <span className="metric w-24 shrink-0 text-right font-medium text-fg">
                    {fmtDailyVal(pt.value, meta.unit)}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-line bg-elevated/50 text-[11px] text-muted">
                <tr>
                  <th className="px-3 py-2">Data</th>
                  <th className="px-3 py-2 text-right">Gasto</th>
                  <th className="px-3 py-2 text-right">CPM</th>
                  <th className="px-3 py-2 text-right">CTR link</th>
                  <th className="px-3 py-2 text-right">Visitas</th>
                  <th className="px-3 py-2 text-right">Compras</th>
                  <th className="px-3 py-2 text-right">Receita líq.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {dailySeries.map((d) => (
                  <tr key={d.date} className={cn(d.isDeliveryGap && "opacity-65")}>
                    <td className="metric px-3 py-2">{d.date}</td>
                    <td className="metric px-3 py-2 text-right">{formatCurrency(d.spend)}</td>
                    <td className="metric px-3 py-2 text-right">
                      {fmtDailyVal(extractDailyVal(d, "cpm"), "brl")}
                    </td>
                    <td className="metric px-3 py-2 text-right">
                      {fmtDailyVal(d.ctrLink, "pct")}
                    </td>
                    <td className="metric px-3 py-2 text-right">{formatInteger(d.lpv)}</td>
                    <td className="metric px-3 py-2 text-right">
                      {commercialIntegrationHealthy ? d.exactApprovedCheckouts : "—"}
                    </td>
                    <td className="metric px-3 py-2 text-right">
                      {commercialIntegrationHealthy ? formatCurrency(d.exactNetRevenue) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 3. Registro de Rodadas e Alterações */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Rodadas de teste"
            description="Histórico de rodadas e verbas acompanhadas neste produto"
            action={
              <Button variant="secondary" size="sm" onClick={onOpenRoundsModal}>
                <FlaskConical className="size-3.5" /> Gerenciar rodadas
              </Button>
            }
          />
          <div className="space-y-2 p-4 text-xs">
            {testRounds.length === 0 ? (
              <p className="text-muted">Nenhuma rodada de teste registrada ainda.</p>
            ) : (
              testRounds.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-line bg-elevated/35 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-semibold text-fg">{r.name}</span>
                      <Badge tone={r.status === "running" ? "positive" : "neutral"}>
                        {r.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Início {r.startedAt} • {r.participantAdKeys.length} anúncio(s)
                      {r.totalSpendLimit !== null && ` • Teto ${formatCurrency(r.totalSpendLimit)}`}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => onSelectRound(r.id)}>
                    Ver no diagnóstico
                  </Button>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Diário de alterações e hipóteses"
            description="Registre mudanças de criativo, página ou orçamento para não misturar períodos"
            action={
              <Button variant="secondary" size="sm" onClick={() => setExpOpen((o) => !o)}>
                <Plus className="size-3.5" /> Registrar alteração
              </Button>
            }
          />
          <div className="space-y-2.5 p-4 text-xs">
            {expOpen && (
              <form
                onSubmit={submitExperiment}
                className="space-y-2 rounded-xl border border-line bg-elevated/35 p-3"
              >
                <input
                  className="input"
                  required
                  value={hypothesis}
                  onChange={(e) => setHypothesis(e.target.value)}
                  placeholder="Hipótese ou alteração realizada (ex.: Nova headline + troca do CTA)"
                />
                <input
                  className="input"
                  value={changeMade}
                  onChange={(e) => setChangeMade(e.target.value)}
                  placeholder="O que mudou na prática? (opcional)"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setExpOpen(false)}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" size="sm" disabled={savingExp}>
                    {savingExp ? "Salvando…" : "Salvar registro"}
                  </Button>
                </div>
              </form>
            )}

            {experiments.length === 0 ? (
              <p className="text-muted">Nenhuma alteração registrada neste dashboard.</p>
            ) : (
              experiments.slice(0, 8).map((ex) => (
                <div
                  key={ex.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-line bg-elevated/30 p-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-fg">{ex.hypothesis}</p>
                    {ex.changeMade && <p className="mt-0.5 text-muted">{ex.changeMade}</p>}
                    <p className="mt-1 text-[10px] text-muted">{ex.startedAt}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <select
                      aria-label={`Estado de ${ex.hypothesis}`}
                      className="select h-7 w-auto text-[11px]"
                      value={ex.outcomeStatus}
                      onChange={(e) =>
                        updateExpStatus(
                          ex.id,
                          e.target.value as DiagnosticExperimentRow["outcomeStatus"],
                        )
                      }
                    >
                      <option value="running">Em curso</option>
                      <option value="promising">Promissor</option>
                      <option value="winner">Vencedor</option>
                      <option value="paused">Pausado</option>
                      <option value="inconclusive">Inconclusivo</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeExp(ex.id)}
                      className="rounded p-1 text-muted hover:text-negative"
                      aria-label="Excluir registro"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

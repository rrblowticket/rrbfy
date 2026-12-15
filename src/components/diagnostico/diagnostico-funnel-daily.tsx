"use client";

import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Table2, TrendingUp } from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import type {
  AttributionViewMode,
  DailyTrendPoint,
  FunnelStepMetric,
} from "@/lib/diagnostico/types";
import { formatCurrency, formatInteger, formatPercent } from "@/lib/utils";
import { MetricHelpButton } from "./diagnostico-help";

function formatShortDate(iso: string): string {
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

export function DiagnosticoFunnelAndDaily({
  funnel,
  dailySeries,
  attributionView,
  showAdvanced,
}: {
  funnel: FunnelStepMetric[];
  dailySeries: DailyTrendPoint[];
  attributionView: AttributionViewMode;
  showAdvanced: boolean;
}) {
  const [tableView, setTableView] = useState(false);

  const maxCount = Math.max(1, ...funnel.map((f) => f.count ?? 0));

  const chartData = dailySeries.map((d) => ({
    date: formatShortDate(d.date),
    fullDate: d.date,
    gasto: d.spend,
    receita:
      attributionView === "fallback_commercial"
        ? d.commercialNetRevenue
        : d.exactNetRevenue,
    vendas:
      attributionView === "fallback_commercial"
        ? d.commercialApprovedCheckouts
        : d.exactApprovedCheckouts,
    connectRate: d.connectRate,
    ctrLink: d.ctrLink,
    isGap: d.isDeliveryGap,
  }));

  return (
    <div className="grid gap-5 xl:grid-cols-12">
      {/* Gráfico A: Funil Visual de Etapas */}
      <Card className="xl:col-span-5">
        <CardHeader
          title="Funil Real de Conversão"
          description="Somas reais do período (nunca médias de taxas diárias)"
          action={<MetricHelpButton metricKey="wilson_95" label="IC 95% e Taxas" />}
        />
        <div className="space-y-3 p-5">
          {funnel.map((step, idx) => {
            const pctWidth =
              step.count !== null && maxCount > 0
                ? Math.max(6, Math.round((step.count / maxCount) * 100))
                : 0;
            const barColor =
              idx === funnel.length - 1
                ? "bg-positive"
                : idx === 0
                  ? "bg-primary/70"
                  : "bg-primary";

            return (
              <div key={step.id} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-fg">{step.label}</span>
                    {step.availability === "integration_error" && (
                      <Badge tone="negative">Erro 401 Hotmart</Badge>
                    )}
                    {step.note && (
                      <span className="text-[11px] text-chart-amber">{step.note}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-semibold text-fg">
                      {step.count !== null ? formatInteger(step.count) : "—"}
                    </span>
                    {step.conversionFromPrev !== null && (
                      <Badge tone="neutral">
                        {formatPercent(step.conversionFromPrev)}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${pctWidth}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span>
                    Custo/evento:{" "}
                    <strong className="text-fg/90">
                      {step.costPerEvent !== null ? formatCurrency(step.costPerEvent) : "—"}
                    </strong>
                  </span>
                  {showAdvanced && step.wilson95 && (
                    <span>
                      IC Wilson 95%: [{step.wilson95[0].toFixed(1)}% ..{" "}
                      {step.wilson95[1].toFixed(1)}%]
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Gráfico B: Série Diária + Alternância Tabela Acessível */}
      <Card className="xl:col-span-7">
        <CardHeader
          title="Série Diária (Mídia, Receita e Taxa de Conexão)"
          description="Dias sem veiculação são preservados como lacuna real sem preencher com zero artificial"
          action={
            <button
              type="button"
              onClick={() => setTableView((v) => !v)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs font-medium text-fg hover:border-primary/40"
            >
              {tableView ? (
                <>
                  <TrendingUp className="size-3.5 text-primary" /> Ver gráfico
                </>
              ) : (
                <>
                  <Table2 className="size-3.5 text-primary" /> Ver em tabela
                </>
              )}
            </button>
          }
        />

        <div className="p-5">
          {dailySeries.length === 0 ? (
            <p className="py-16 text-center text-xs text-muted">
              Nenhum dia no intervalo selecionado.
            </p>
          ) : tableView ? (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-muted">
                    <th className="py-2 pr-3 font-medium">Data</th>
                    <th className="py-2 pr-3 font-medium">Gasto</th>
                    <th className="py-2 pr-3 font-medium">Imp.</th>
                    <th className="py-2 pr-3 font-medium">Cliques</th>
                    <th className="py-2 pr-3 font-medium">LPV</th>
                    <th className="py-2 pr-3 font-medium">Connect</th>
                    <th className="py-2 pr-3 font-medium">Vendas</th>
                    <th className="py-2 font-medium">Rec. Líq.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {dailySeries.map((d) => (
                    <tr
                      key={d.date}
                      className={d.isDeliveryGap ? "bg-elevated/30 text-muted" : ""}
                    >
                      <td className="py-2 pr-3 font-mono">
                        {formatShortDate(d.date)}
                        {d.isDeliveryGap && (
                          <span className="ml-1.5 text-[10px] text-chart-amber">
                            (pausado/sem entrega)
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3 font-mono">{formatCurrency(d.spend)}</td>
                      <td className="py-2 pr-3 font-mono">{formatInteger(d.impressions)}</td>
                      <td className="py-2 pr-3 font-mono">
                        {formatInteger(d.outboundClicks ?? d.linkClicks)}
                      </td>
                      <td className="py-2 pr-3 font-mono">{formatInteger(d.lpv)}</td>
                      <td className="py-2 pr-3 font-mono">
                        {d.connectRate !== null ? `${d.connectRate}%` : "—"}
                      </td>
                      <td className="py-2 pr-3 font-mono">
                        {attributionView === "fallback_commercial"
                          ? d.commercialApprovedCheckouts
                          : d.exactApprovedCheckouts}
                      </td>
                      <td className="py-2 font-mono text-positive">
                        {formatCurrency(
                          attributionView === "fallback_commercial"
                            ? d.commercialNetRevenue
                            : d.exactNetRevenue,
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-[310px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 10, right: 12, left: -12, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-line)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: "var(--color-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="money"
                    tick={{ fill: "var(--color-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `R$${v}`}
                  />
                  <YAxis
                    yAxisId="pct"
                    orientation="right"
                    domain={[0, 100]}
                    tick={{ fill: "var(--color-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-surface)",
                      borderColor: "var(--color-line)",
                      borderRadius: "0.75rem",
                      fontSize: "12px",
                    }}
                    formatter={(val, name) => {
                      if (name === "Connect Rate") {
                        return val !== null && val !== undefined ? `${val}%` : "Sem clique";
                      }
                      return formatCurrency(Number(val ?? 0));
                    }}
                  />
                  <Bar
                    yAxisId="money"
                    dataKey="gasto"
                    name="Gasto Mídia"
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                  <Bar
                    yAxisId="money"
                    dataKey="receita"
                    name="Receita Líquida"
                    fill="#10b981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={26}
                  />
                  <Line
                    yAxisId="pct"
                    type="monotone"
                    dataKey="connectRate"
                    name="Connect Rate"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    connectNulls={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

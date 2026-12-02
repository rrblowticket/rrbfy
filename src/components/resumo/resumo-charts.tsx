"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ResumoData } from "@/lib/data/resumo";
import { Card, CardHeader } from "@/components/ui/card";
import {
  formatCompactCurrency,
  formatCurrency,
  formatInteger,
  formatPercent,
} from "@/lib/utils";

const AXIS_STYLE = { fill: "#9CA3AF", fontSize: 11 };
const GRID_STROKE = "#2A3441";

function ChartTooltip({
  active,
  payload,
  label,
  currency = true,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color?: string }[];
  label?: string;
  currency?: boolean;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-xl">
      {label && <p className="mb-1.5 font-medium text-fg">{label}</p>}
      <ul className="space-y-1">
        {payload.map((entry) => (
          <li key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted">
              <span
                className="size-2 rounded-full"
                style={{ backgroundColor: entry.color ?? "#2563EB" }}
              />
              {entry.name}
            </span>
            <span className="metric font-medium text-fg">
              {currency
                ? formatCurrency(Number(entry.value ?? 0))
                : formatInteger(Number(entry.value ?? 0))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 1. Funil de Conversão (Meta Ads) */
function ConversionFunnelCard({ funnel }: { funnel: ResumoData["funnel"] }) {
  const stages = [
    { label: "Cliques", value: funnel.clicks, color: "#9896DC" },
    { label: "Vis. Página", value: funnel.pageViews, color: "#2563EB" },
    { label: "ICs", value: funnel.ics, color: "#F59E0B" },
    { label: "Vendas Inic.", value: funnel.initiatedSales, color: "#10B981" },
    { label: "Vendas Apr.", value: funnel.approvedSales, color: "#21FFA2" },
  ];

  const maxVal = Math.max(1, ...stages.map((s) => s.value));
  const hasValues = stages.some((s) => s.value > 0);

  return (
    <Card>
      <CardHeader
        title="Funil de Conversão (Meta Ads)"
        description="Taxas de passagem entre etapas e valores absolutos"
      />
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-5 items-end gap-2 sm:gap-4" style={{ minHeight: 220 }}>
          {stages.map((stage, idx) => {
            const prev = idx > 0 ? stages[idx - 1].value : null;
            const passRate = prev && prev > 0 ? (stage.value / prev) * 100 : 0;
            const heightPct = hasValues
              ? Math.max(12, Math.round((stage.value / maxVal) * 100))
              : 100 - idx * 14;

            return (
              <div key={stage.label} className="flex h-full flex-col items-center justify-end">
                {/* Step conversion rate */}
                <span className="metric mb-2 text-[11px] font-medium text-muted">
                  {idx === 0 ? "100%" : formatPercent(passRate)}
                </span>

                {/* Funnel column */}
                <div className="flex h-36 w-full items-end">
                  <div
                    className="w-full rounded-t-lg border border-b-0 transition-all duration-500"
                    style={{
                      height: `${heightPct}%`,
                      borderColor: `${stage.color}55`,
                      background: hasValues
                        ? `linear-gradient(180deg, ${stage.color}44 0%, ${stage.color}14 100%)`
                        : `linear-gradient(180deg, ${stage.color}18 0%, ${stage.color}08 100%)`,
                    }}
                  />
                </div>

                {/* Label + absolute value at base */}
                <div className="mt-2.5 w-full border-t border-line pt-2 text-center">
                  <p className="truncate text-[11px] font-medium text-muted">
                    {stage.label}
                  </p>
                  <p className="metric mt-0.5 text-sm font-semibold text-fg">
                    {formatInteger(stage.value)}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

/** 2. Faturamento x Investimento x Lucro por Hora (acumulado 00:00 às 23:00) */
function CumulativeHourlyCard({ data }: { data: ResumoData["hourlyCumulative"] }) {
  return (
    <Card>
      <CardHeader
        title="Faturamento x Investimento x Lucro por Hora"
        description="Acumulado de 00:00 às 23:00"
      />
      <div className="h-[270px] w-full p-4">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="gradRev" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradSpend" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="gradProfit" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#9896DC" stopOpacity={0.28} />
                <stop offset="95%" stopColor="#9896DC" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="hour" tick={AXIS_STYLE} tickLine={false} axisLine={false} interval={3} />
            <YAxis
              tick={AXIS_STYLE}
              tickLine={false}
              axisLine={false}
              width={64}
              tickFormatter={(v) => formatCompactCurrency(Number(v))}
            />
            <Tooltip content={<ChartTooltip />} />
            <Legend wrapperStyle={{ fontSize: 12, color: "#9CA3AF" }} />
            <Area
              type="monotone"
              dataKey="revenue"
              name="Faturamento"
              stroke="#10B981"
              strokeWidth={2}
              fill="url(#gradRev)"
            />
            <Area
              type="monotone"
              dataKey="spend"
              name="Investimento"
              stroke="#2563EB"
              strokeWidth={2}
              fill="url(#gradSpend)"
            />
            <Area
              type="monotone"
              dataKey="profit"
              name="Lucro"
              stroke="#9896DC"
              strokeWidth={2}
              fill="url(#gradProfit)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** 3. Lucro por Horário (barras azuis/verdes para lucro e vermelhas para prejuízo) */
function HourlyProfitCard({ data }: { data: ResumoData["hourlyBar"] }) {
  return (
    <Card>
      <CardHeader
        title="Lucro por Horário"
        description="Resultado líquido hora a hora (00:00 às 23:00)"
      />
      <div className="h-[260px] w-full p-4">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="hour" tick={AXIS_STYLE} tickLine={false} axisLine={false} interval={3} />
            <YAxis
              tick={AXIS_STYLE}
              tickLine={false}
              axisLine={false}
              width={64}
              tickFormatter={(v) => formatCompactCurrency(Number(v))}
            />
            <ReferenceLine y={0} stroke="#374151" />
            <Tooltip content={<ChartTooltip />} />
            <Bar dataKey="profit" name="Lucro" radius={[4, 4, 0, 0]}>
              {data.map((entry) => (
                <Cell
                  key={entry.hour}
                  fill={entry.profit < 0 ? "#EF4444" : "#10B981"}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** 4. Vendas por Horário (00:00 às 23:00) */
function HourlySalesCard({ data }: { data: ResumoData["hourlyBar"] }) {
  return (
    <Card>
      <CardHeader
        title="Vendas por Horário"
        description="Quantidade de vendas aprovadas de 00:00 às 23:00"
      />
      <div className="h-[260px] w-full p-4">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="hour" tick={AXIS_STYLE} tickLine={false} axisLine={false} interval={3} />
            <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={38} allowDecimals={false} />
            <Tooltip content={<ChartTooltip currency={false} />} />
            <Bar dataKey="sales" name="Vendas" fill="#2563EB" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

/** 5. Vendas por Pagamento (rosca), Vendas por Fonte e Taxa de Aprovação */
function PaymentSourceApprovalRow({ data }: { data: ResumoData }) {
  const totalPayment = data.paymentDonut.reduce((acc, d) => acc + d.value, 0);
  const donutData =
    totalPayment > 0
      ? data.paymentDonut
      : [{ name: "Sem vendas", value: 1, amount: 0, color: "#1F2937" }];

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* Vendas por Pagamento */}
      <Card>
        <CardHeader title="Vendas por Pagamento" description="Pix, Cartão, Débito e Boleto" />
        <div className="flex flex-col items-center gap-4 p-5 sm:flex-row">
          <div className="relative h-40 w-40 shrink-0">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <PieChart>
                <Pie
                  data={donutData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={48}
                  outerRadius={68}
                  stroke="#111827"
                  strokeWidth={2}
                >
                  {donutData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                {totalPayment > 0 && <Tooltip content={<ChartTooltip currency={false} />} />}
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div>
                <p className="metric text-lg font-semibold text-fg">
                  {formatInteger(totalPayment)}
                </p>
                <p className="text-[11px] text-muted">vendas</p>
              </div>
            </div>
          </div>

          <ul className="w-full space-y-2.5 text-xs">
            {data.paymentDonut.map((p) => {
              const pct = totalPayment > 0 ? (p.value / totalPayment) * 100 : 0;
              return (
                <li key={p.name} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-muted">
                    <span
                      className="size-2.5 rounded-sm"
                      style={{ backgroundColor: p.color }}
                    />
                    {p.name}
                  </span>
                  <span className="metric font-medium text-fg">
                    {formatInteger(p.value)} ({formatPercent(pct)})
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </Card>

      {/* Vendas por Fonte */}
      <Card>
        <CardHeader title="Vendas por Fonte" description="Origem (utm_source)" />
        <div className="p-5">
          {data.salesBySource.length === 0 ? (
            <div className="flex h-36 items-center justify-center text-center text-xs text-muted">
              Nenhuma venda atribuída no período.
            </div>
          ) : (
            <ul className="space-y-3">
              {data.salesBySource.slice(0, 5).map((item) => {
                const maxCount = Math.max(1, data.salesBySource[0]?.count ?? 1);
                const width = (item.count / maxCount) * 100;
                return (
                  <li key={item.source}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-fg">{item.source}</span>
                      <span className="metric text-muted">
                        {formatInteger(item.count)} · {formatCurrency(item.revenue)}
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-elevated">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${width}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {/* Taxa de Aprovação */}
      <Card>
        <CardHeader title="Taxa de Aprovação" description="Cartão, Pix e Boleto" />
        <div className="space-y-4 p-5">
          {data.approvalRates.map((item) => (
            <div key={item.method}>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-fg">{item.method}</span>
                <span className="metric text-muted">
                  <strong className="text-fg">{formatPercent(item.rate)}</strong>{" "}
                  ({formatInteger(item.approved)}/{formatInteger(item.total)})
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-elevated">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, item.rate)}%`,
                    backgroundColor:
                      item.method === "Pix"
                        ? "#21FFA2"
                        : item.method === "Cartão"
                          ? "#2563EB"
                          : "#F59E0B",
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

/** 6. Vendas por Dia da Semana */
function WeekdaySalesCard({ data }: { data: ResumoData["salesByWeekday"] }) {
  return (
    <Card>
      <CardHeader
        title="Vendas por Dia da Semana"
        description="Distribuição de vendas aprovadas de domingo a sábado"
      />
      <div className="h-[250px] w-full p-4">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={GRID_STROKE} strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="day" tick={AXIS_STYLE} tickLine={false} axisLine={false} />
            <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} width={38} allowDecimals={false} />
            <Tooltip content={<ChartTooltip currency={false} />} />
            <Bar dataKey="sales" name="Vendas" fill="#9896DC" radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

export function ResumoCharts({ data }: { data: ResumoData }) {
  return (
    <div className="mt-6 space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <ConversionFunnelCard funnel={data.funnel} />
        <CumulativeHourlyCard data={data.hourlyCumulative} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <HourlyProfitCard data={data.hourlyBar} />
        <HourlySalesCard data={data.hourlyBar} />
      </div>

      <PaymentSourceApprovalRow data={data} />

      <WeekdaySalesCard data={data.salesByWeekday} />
    </div>
  );
}

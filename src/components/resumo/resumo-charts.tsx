"use client";

import { Info } from "lucide-react";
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
  cn,
  formatCompactCurrency,
  formatCurrency,
  formatInteger,
  formatPercent,
} from "@/lib/utils";

const AXIS_STYLE = { fill: "var(--color-muted)", fontSize: 11 };
const GRID_STROKE = "var(--color-line)";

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
                style={{ backgroundColor: entry.color ?? "var(--color-primary)" }}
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

/** 1. Funil de Conversão (Meta Ads) — estilo onda Bézier horizontal da Utmify */
export function ConversionFunnelCard({
  funnel,
  valuesHidden = false,
}: {
  funnel: ResumoData["funnel"];
  valuesHidden?: boolean;
}) {
  const stages = [
    { label: "Cliques", value: funnel.clicks },
    { label: "Vis. Página", value: funnel.pageViews },
    { label: "ICs", value: funnel.ics },
    { label: "Vendas Inic.", value: funnel.initiatedSales },
    { label: "Vendas Apr.", value: funnel.approvedSales },
  ];

  const hasValues = stages.some((s) => s.value > 0);
  const base =
    funnel.clicks > 0
      ? funnel.clicks
      : hasValues
        ? Math.max(1, ...stages.map((s) => s.value))
        : 0;

  const SVG_W = 1000;
  const SVG_H = 220;
  const CY = SVG_H / 2;
  const MAX_HALF = 104;
  const MIN_HALF = 7;

  const halfHeights = stages.map((s) => {
    if (!hasValues || base <= 0) return MIN_HALF;
    const ratio = Math.min(1, Math.max(0, s.value / base));
    return Math.max(MIN_HALF, ratio * MAX_HALF);
  });

  // Boundary heights at x = 0, 200, 400, 600, 800, 1000
  const H = [
    halfHeights[0],
    halfHeights[1],
    halfHeights[2],
    halfHeights[3],
    halfHeights[4],
    halfHeights[4],
  ];
  const X = [0, 200, 400, 600, 800, 1000];
  const CTRL = 95;

  const topSegments: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    topSegments.push(
      `C ${X[i] + CTRL} ${(CY - H[i]).toFixed(2)}, ${X[i + 1] - CTRL} ${(CY - H[i + 1]).toFixed(2)}, ${X[i + 1]} ${(CY - H[i + 1]).toFixed(2)}`,
    );
  }

  const bottomSegments: string[] = [];
  for (let i = 4; i >= 0; i -= 1) {
    bottomSegments.push(
      `C ${X[i + 1] - CTRL} ${(CY + H[i + 1]).toFixed(2)}, ${X[i] + CTRL} ${(CY + H[i]).toFixed(2)}, ${X[i]} ${(CY + H[i]).toFixed(2)}`,
    );
  }

  const wavePath = `M 0 ${(CY - H[0]).toFixed(2)} ${topSegments.join(" ")} L ${SVG_W} ${(CY + H[5]).toFixed(2)} ${bottomSegments.join(" ")} Z`;

  return (
    <Card className="flex h-full flex-col p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">
          Funil de Conversão (Meta Ads)
        </h2>
        <span className="group/tip relative inline-flex shrink-0">
          <button
            type="button"
            data-no-drag
            aria-label="Explicação: Funil de Conversão (Meta Ads)"
            className="grid size-4 place-items-center rounded-full text-muted/80 transition-colors hover:text-fg focus:outline-none"
          >
            <Info className="size-3.5" />
          </button>
          <span
            role="tooltip"
            className="pointer-events-none invisible absolute top-full right-0 z-50 mt-2 w-64 rounded-lg border border-line bg-elevated px-2.5 py-2 text-[11px] leading-relaxed font-normal text-fg opacity-0 shadow-xl transition-opacity group-hover/tip:visible group-hover/tip:opacity-100"
          >
            Taxa de passagem desde Cliques no anúncio até Vendas Aprovadas no checkout.
          </span>
        </span>
      </div>

      <div className="relative mt-4 flex min-h-[210px] flex-1 flex-col">
        {/* Onda Bézier horizontal atrás das porcentagens e divisores */}
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-x-0 top-7 bottom-7",
            valuesHidden && "opacity-60 blur-[2px]",
          )}
        >
          <svg
            viewBox={`0 0 ${SVG_W} ${SVG_H}`}
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible"
          >
            <defs>
              <linearGradient
                id="utmifyFunnelGrad"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#0B6DFF" />
                <stop offset="24%" stopColor="#2B5CE6" />
                <stop offset="48%" stopColor="#5A4AD1" />
                <stop offset="74%" stopColor="#8C3B9E" />
                <stop offset="100%" stopColor="#C82B77" />
              </linearGradient>
            </defs>
            <path d={wavePath} fill="url(#utmifyFunnelGrad)" />
          </svg>
        </div>

        {/* 5 colunas com divisórias verticais atravessando todo o funil */}
        <div className="relative z-10 grid flex-1 grid-cols-5">
          {stages.map((stage, idx) => {
            const rawPct = base > 0 ? (stage.value / base) * 100 : 0;
            const pctLabel = !hasValues
              ? "0%"
              : Math.abs(rawPct - Math.round(rawPct)) < 0.05
                ? `${Math.round(rawPct)}%`
                : `${rawPct.toFixed(1)}%`;

            return (
              <div
                key={stage.label}
                className={cn(
                  "flex flex-col items-center justify-between px-1 py-0.5 text-center",
                  idx > 0 && "border-l border-indigo-400/20",
                )}
              >
                <span className="truncate text-[11px] font-semibold text-fg/90 sm:text-xs">
                  {stage.label}
                </span>

                <span className="metric text-xs font-bold text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)] sm:text-sm">
                  {valuesHidden ? "••%" : pctLabel}
                </span>

                <span className="metric text-xs font-semibold text-fg/90 sm:text-sm">
                  {valuesHidden ? "••" : formatInteger(stage.value)}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </Card>
  );
}

/** 2. Faturamento x Investimento x Lucro por Hora (acumulado 00:00 às 23:00) */
export function CumulativeHourlyCard({
  data,
  valuesHidden = false,
}: {
  data: ResumoData["hourlyCumulative"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Faturamento x Investimento x Lucro por Hora"
        description="Acumulado de 00:00 às 23:00"
      />
      <div
        className={cn(
          "min-h-[210px] w-full flex-1 p-4",
          valuesHidden && "sensitive-blur",
        )}
      >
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
            <Legend wrapperStyle={{ fontSize: 12, color: "var(--color-muted)" }} />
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
export function HourlyProfitCard({
  data,
  valuesHidden = false,
}: {
  data: ResumoData["hourlyBar"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Lucro por Horário"
        description="Resultado líquido hora a hora (00:00 às 23:00)"
      />
      <div
        className={cn(
          "min-h-[210px] w-full flex-1 p-4",
          valuesHidden && "sensitive-blur",
        )}
      >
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
            <ReferenceLine y={0} stroke="var(--color-line)" />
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
export function HourlySalesCard({
  data,
  valuesHidden = false,
}: {
  data: ResumoData["hourlyBar"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Vendas por Horário"
        description="Quantidade de vendas aprovadas de 00:00 às 23:00"
      />
      <div
        className={cn(
          "min-h-[210px] w-full flex-1 p-4",
          valuesHidden && "sensitive-blur",
        )}
      >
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

/** 5A. Vendas por Pagamento (rosca) */
export function PaymentDonutCard({
  paymentDonut,
  valuesHidden = false,
}: {
  paymentDonut: ResumoData["paymentDonut"];
  valuesHidden?: boolean;
}) {
  const totalPayment = paymentDonut.reduce((acc, d) => acc + d.value, 0);
  const donutData =
    totalPayment > 0
      ? paymentDonut
      : [{ name: "Sem vendas", value: 1, amount: 0, color: "#334155" }];

  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="Vendas por Pagamento" description="Pix, Cartão, Débito e Boleto" />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-5 sm:flex-row">
        <div className="relative h-40 w-40 shrink-0">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <PieChart>
              <Pie
                data={donutData}
                dataKey="value"
                nameKey="name"
                innerRadius={48}
                outerRadius={68}
                stroke="var(--color-surface)"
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
                {valuesHidden ? "••" : formatInteger(totalPayment)}
              </p>
              <p className="text-[11px] text-muted">vendas</p>
            </div>
          </div>
        </div>

        <ul className="w-full space-y-2.5 text-xs">
          {paymentDonut.map((p) => {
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
                  {valuesHidden
                    ? "•• (••%)"
                    : `${formatInteger(p.value)} (${formatPercent(pct)})`}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

/** 5B. Vendas por Fonte */
export function SalesBySourceCard({
  salesBySource,
  valuesHidden = false,
}: {
  salesBySource: ResumoData["salesBySource"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="Vendas por Fonte" description="Origem (utm_source)" />
      <div className="flex-1 overflow-y-auto p-5">
        {salesBySource.length === 0 ? (
          <div className="flex h-full min-h-32 items-center justify-center text-center text-xs text-muted">
            Nenhuma venda atribuída no período.
          </div>
        ) : (
          <ul className="space-y-3">
            {salesBySource.slice(0, 5).map((item) => {
              const maxCount = Math.max(1, salesBySource[0]?.count ?? 1);
              const width = (item.count / maxCount) * 100;
              return (
                <li key={item.source}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="truncate font-medium text-fg">{item.source}</span>
                    <span className="metric text-muted">
                      {valuesHidden
                        ? "•• · R$ ••••"
                        : `${formatInteger(item.count)} · ${formatCurrency(item.revenue)}`}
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
  );
}

/** 5C. Taxa de Aprovação */
export function ApprovalRatesCard({
  approvalRates,
  valuesHidden = false,
}: {
  approvalRates: ResumoData["approvalRates"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader title="Taxa de Aprovação" description="Cartão, Pix e Boleto" />
      <div className="flex flex-1 flex-col justify-center space-y-4 p-5">
        {approvalRates.map((item) => (
          <div key={item.method}>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-fg">{item.method}</span>
              <span className="metric text-muted">
                <strong className="text-fg">
                  {valuesHidden ? "••%" : formatPercent(item.rate)}
                </strong>{" "}
                ({valuesHidden ? "•/•" : `${formatInteger(item.approved)}/${formatInteger(item.total)}`})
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
  );
}

/** 6. Vendas por Dia da Semana */
export function WeekdaySalesCard({
  data,
  valuesHidden = false,
}: {
  data: ResumoData["salesByWeekday"];
  valuesHidden?: boolean;
}) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Vendas por Dia da Semana"
        description="Distribuição de vendas aprovadas de domingo a sábado"
      />
      <div
        className={cn(
          "min-h-[210px] w-full flex-1 p-4",
          valuesHidden && "sensitive-blur",
        )}
      >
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

      <div className="grid gap-4 lg:grid-cols-3">
        <PaymentDonutCard paymentDonut={data.paymentDonut} />
        <SalesBySourceCard salesBySource={data.salesBySource} />
        <ApprovalRatesCard approvalRates={data.approvalRates} />
      </div>

      <WeekdaySalesCard data={data.salesByWeekday} />
    </div>
  );
}

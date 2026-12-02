"use client";

import { useState } from "react";
import Link from "next/link";
import { Columns3, Plug, Search } from "lucide-react";
import type { MetricRow, PlatformId, PlatformLevel } from "@/lib/types/analytics";
import { PLATFORMS } from "@/lib/platforms";
import { aggregate, deriveKpis } from "@/lib/metrics";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { buttonClasses } from "@/components/ui/button";
import { FilterBar, SelectField } from "@/components/dashboard/filter-bar";
import { cn, formatCurrency, formatInteger, formatPercent, formatRoas } from "@/lib/utils";

const LEVELS: PlatformLevel[] = ["accounts", "campaigns", "adsets", "ads"];

export function PlatformView({
  platform,
  rowsByLevel,
}: {
  platform: PlatformId;
  rowsByLevel: Record<PlatformLevel, MetricRow[]>;
}) {
  const info = PLATFORMS[platform];
  const [level, setLevel] = useState<PlatformLevel>("campaigns");
  const [query, setQuery] = useState("");

  const rows = rowsByLevel[level].filter((r) =>
    r.name.toLowerCase().includes(query.toLowerCase()),
  );
  const totals = aggregate(rows);
  const totalKpis = deriveKpis(totals);

  const columns: Column<MetricRow>[] = [
    {
      key: "status",
      header: "Status",
      align: "center",
      className: "w-16",
      render: (r) => (
        <Switch
          label={`Ativar/pausar ${r.name}`}
          defaultChecked={r.status === "active"}
          tone="positive"
        />
      ),
    },
    {
      key: "name",
      header: info.levels[level].replace(/s$/, ""),
      className: "max-w-[320px]",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{r.name}</p>
          <p className="metric truncate text-xs text-muted">ID {r.externalId}</p>
        </div>
      ),
    },
    {
      key: "budget",
      header: "Orçamento",
      numeric: true,
      render: (r) => (r.dailyBudget === null ? "—" : formatCurrency(r.dailyBudget)),
    },
    { key: "sales", header: "Vendas", numeric: true, render: (r) => formatInteger(r.metrics.approvedSales) },
    { key: "cpa", header: "CPA", numeric: true, render: (r) => formatCurrency(deriveKpis(r.metrics).cpa) },
    { key: "spend", header: "Gastos", numeric: true, render: (r) => formatCurrency(r.metrics.spend) },
    { key: "revenue", header: "Faturamento", numeric: true, render: (r) => formatCurrency(r.metrics.revenue) },
    {
      key: "profit",
      header: "Lucro",
      numeric: true,
      render: (r) => (
        <span className={r.metrics.profit < 0 ? "text-negative" : r.metrics.profit > 0 ? "text-positive" : ""}>
          {formatCurrency(r.metrics.profit)}
        </span>
      ),
    },
    {
      key: "roas",
      header: "ROAS",
      numeric: true,
      render: (r) => {
        const roas = deriveKpis(r.metrics).roas;
        return (
          <span className={r.metrics.spend > 0 ? (roas < 1 ? "text-negative" : "text-positive") : ""}>
            {formatRoas(roas)}
          </span>
        );
      },
    },
    { key: "margin", header: "Margem", numeric: true, render: (r) => formatPercent(deriveKpis(r.metrics).margin) },
    { key: "ctr", header: "CTR", numeric: true, render: (r) => formatPercent(deriveKpis(r.metrics).ctr) },
  ];

  const summary = [
    { label: "Gastos", value: formatCurrency(totals.spend) },
    { label: "Faturamento", value: formatCurrency(totals.revenue) },
    { label: "Lucro", value: formatCurrency(totals.profit), tone: totals.profit < 0 ? "text-negative" : totals.profit > 0 ? "text-positive" : "" },
    { label: "ROAS", value: formatRoas(totalKpis.roas) },
    { label: "CPA", value: formatCurrency(totalKpis.cpa) },
    { label: "Vendas", value: formatInteger(totals.approvedSales) },
  ];

  return (
    <>
      <FilterBar>
        <SelectField
          id={`${platform}-account`}
          label="Conta de anúncio"
          options={[{ value: "all", label: "Todas as contas" }]}
        />
        <SelectField
          id={`${platform}-status`}
          label="Status"
          className="min-w-[140px]"
          options={[
            { value: "all", label: "Qualquer status" },
            { value: "active", label: "Ativos" },
            { value: "paused", label: "Pausados" },
          ]}
        />
      </FilterBar>

      {/* Totals strip */}
      <div className="card mb-4 grid grid-cols-2 divide-line sm:grid-cols-3 lg:grid-cols-6 lg:divide-x">
        {summary.map((m) => (
          <div key={m.label} className="px-4 py-3.5">
            <p className="text-xs text-muted">{m.label}</p>
            <p className={cn("metric mt-1 text-lg font-semibold text-fg", m.tone)}>{m.value}</p>
          </div>
        ))}
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-line p-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="tablist" aria-label="Nível" className="flex gap-1 overflow-x-auto">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                id={`${platform}-tab-${l}`}
                aria-selected={level === l}
                onClick={() => setLevel(l)}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                  level === l ? "bg-primary text-white" : "text-muted hover:bg-elevated hover:text-fg",
                )}
              >
                {info.levels[l]}
                <span
                  className={cn(
                    "metric rounded px-1.5 text-[11px]",
                    level === l ? "bg-white/20" : "bg-elevated",
                  )}
                >
                  {rowsByLevel[l].length}
                </span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <label className="relative block w-full sm:w-64">
              <span className="sr-only">Buscar</span>
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <input
                id={`${platform}-search`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Buscar ${info.levels[level].toLowerCase()}`}
                className="input h-8 pl-9 text-xs"
              />
            </label>
            <button type="button" className={buttonClasses({ variant: "secondary", size: "sm" })} aria-label="Colunas">
              <Columns3 /> <span className="hidden sm:inline">Colunas</span>
            </button>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={rows}
          minWidth={1100}
          empty={
            <EmptyState
              icon={Plug}
              title={`Nenhuma conta ${info.name} conectada`}
              description={`Conecte suas contas de anúncio ${info.name} para ver ${info.levels[level].toLowerCase()} com vendas, CPA, lucro e ROAS em tempo real.`}
              action={
                <div className="flex flex-col items-center gap-3">
                  <Link href="/integracoes" className={buttonClasses()}>
                    <Plug /> Conectar {info.name}
                  </Link>
                  {!info.connectorReady && <Badge tone="warning">Integração via API chega na Etapa 2</Badge>}
                </div>
              }
            />
          }
        />
      </Card>
    </>
  );
}

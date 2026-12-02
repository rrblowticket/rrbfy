"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Info,
  Plug,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type { MetaLevel, MetaPageData, MetaTableRow } from "@/lib/data/meta";
import type { ResumoPeriod } from "@/lib/data/resumo";
import { useDashboards, useNow } from "@/components/providers/dashboard-provider";
import { Card, Badge } from "@/components/ui/card";
import { Button, buttonClasses } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  cn,
  formatCurrency,
  formatDecimal,
  formatInteger,
  formatPercent,
  formatRoas,
} from "@/lib/utils";

const TABS: { id: MetaLevel; label: string }[] = [
  { id: "accounts", label: "Contas" },
  { id: "campaigns", label: "Campanhas" },
  { id: "adsets", label: "Conjuntos" },
  { id: "ads", label: "Anúncios" },
];

const PERIODS: { value: ResumoPeriod; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last_7d", label: "Últimos 7 dias" },
  { value: "this_month", label: "Este mês" },
  { value: "custom", label: "Personalizado" },
];

const BANNER_KEY = "rrbfy:meta-period-banner-dismissed";

function formatShortDate(iso: string | null) {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "—";
  }
}

function relativeSync(ts: number | null, now: number | null) {
  if (ts === null || now === null) return "Atualizado agora mesmo";
  const mins = Math.max(0, Math.floor((now - ts) / 60_000));
  if (mins < 1) return "Atualizado agora mesmo";
  if (mins === 1) return "Atualizado há 1 minuto";
  if (mins < 60) return `Atualizado há ${mins} minutos`;
  const hrs = Math.floor(mins / 60);
  return `Atualizado há ${hrs} ${hrs === 1 ? "hora" : "horas"}`;
}

const emptySub = () => () => {};
function useBannerDismissed() {
  return useSyncExternalStore(
    emptySub,
    () => {
      try {
        return localStorage.getItem(BANNER_KEY) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
}

export function MetaView({ data }: { data: MetaPageData }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    refresh,
    refreshing,
    lastUpdated,
    syncMessage,
    registerCsvExport,
  } = useDashboards();
  const now = useNow();

  const urlTab = searchParams.get("tab");
  const tab: MetaLevel =
    urlTab === "accounts" ||
    urlTab === "campaigns" ||
    urlTab === "adsets" ||
    urlTab === "ads"
      ? urlTab
      : data.filters.tab;

  const [search, setSearch] = useState(data.filters.q);
  const storedDismissed = useBannerDismissed();
  const [localDismissed, setLocalDismissed] = useState(false);
  const bannerDismissed = storedDismissed || localDismissed;
  const [statusOverrides, setStatusOverrides] = useState<
    Record<string, "active" | "paused">
  >({});

  function updateParams(patch: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(patch).forEach(([k, v]) => {
      if (!v || v === "all") params.delete(k);
      else params.set(k, v);
    });
    if (patch.periodo && patch.periodo !== "custom") {
      params.delete("from");
      params.delete("to");
    }
    const qs = params.toString();
    router.push(qs ? `/meta?${qs}` : "/meta");
  }

  const rawRows = data.rowsByLevel[tab];

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rawRows
      .map((r) => ({
        ...r,
        status: statusOverrides[r.id] ?? r.status,
      }))
      .filter((r) => {
        if (!q) return true;
        return (
          r.name.toLowerCase().includes(q) ||
          r.externalId.toLowerCase().includes(q)
        );
      });
  }, [rawRows, search, statusOverrides]);

  const totals = useMemo(() => {
    const sum = rows.reduce(
      (acc, r) => {
        acc.budget += r.budget;
        acc.sales += r.sales;
        acc.spend += r.spend;
        acc.revenue += r.revenue;
        acc.impressions += r.impressions;
        acc.linkClicks += r.linkClicks;
        acc.pageViews += r.pageViews;
        return acc;
      },
      {
        budget: 0,
        sales: 0,
        spend: 0,
        revenue: 0,
        impressions: 0,
        linkClicks: 0,
        pageViews: 0,
      },
    );
    const profit = sum.revenue - sum.spend;
    return {
      ...sum,
      profit,
      cpa: sum.sales > 0 ? sum.spend / sum.sales : 0,
      roas: sum.spend > 0 ? sum.revenue / sum.spend : 0,
      cpm: sum.impressions > 0 ? (sum.spend / sum.impressions) * 1000 : 0,
      ctr: sum.impressions > 0 ? (sum.linkClicks / sum.impressions) * 100 : 0,
      cpc: sum.linkClicks > 0 ? sum.spend / sum.linkClicks : 0,
      costPerPageView: sum.pageViews > 0 ? sum.spend / sum.pageViews : 0,
    };
  }, [rows]);

  const exportCsv = useCallback(() => {
    const headers = [
      "Status",
      "Nome",
      "ID",
      "Orçamento",
      "Vendas",
      "CPA",
      "Gastos",
      "Faturamento",
      "Lucro",
      "ROAS",
      "Impressões",
      "CPM",
      "Cliques no link",
      "CTR (%)",
      "CPC",
      "Vis. Página",
      "Custo por Vis. Página",
    ];
    const escape = (v: string | number) =>
      `"${String(v).replace(/"/g, '""')}"`;

    const csvRows = [
      headers.map(escape).join(";"),
      ...rows.map((r) =>
        [
          r.status === "active" ? "Ativo" : "Pausado",
          r.name,
          r.externalId,
          formatDecimal(r.budget),
          r.sales,
          formatDecimal(r.cpa),
          formatDecimal(r.spend),
          formatDecimal(r.revenue),
          formatDecimal(r.profit),
          formatDecimal(r.roas),
          r.impressions,
          formatDecimal(r.cpm),
          r.linkClicks,
          formatDecimal(r.ctr),
          formatDecimal(r.cpc),
          r.pageViews,
          formatDecimal(r.costPerPageView),
        ]
          .map(escape)
          .join(";"),
      ),
    ];

    const blob = new Blob(["\uFEFF" + csvRows.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rrbfy-meta-${tab}-${data.filters.from}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [rows, tab, data.filters.from]);

  useEffect(() => {
    registerCsvExport(exportCsv);
    return () => registerCsvExport(null);
  }, [registerCsvExport, exportCsv]);

  async function onToggleStatus(row: MetaTableRow, active: boolean) {
    const next = active ? "active" : "paused";
    setStatusOverrides((prev) => ({ ...prev, [row.id]: next }));
    await fetch("/api/meta/status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        level: tab,
        externalId: tab === "accounts" ? row.id : row.externalId,
        active,
      }),
    }).catch(() => null);
  }

  const showTrafficFirst = tab === "adsets" || tab === "ads";

  const financialColumns: Column<MetaTableRow>[] = [
    {
      key: "status",
      header: "Status",
      align: "center",
      className: "w-16",
      render: (r) => (
        <Switch
          label={`Ativar/pausar ${r.name}`}
          checked={r.status === "active"}
          onCheckedChange={(checked) => onToggleStatus(r, checked)}
          tone="positive"
        />
      ),
    },
    {
      key: "name",
      header: "Nome",
      className: "max-w-[280px]",
      render: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-fg">{r.name}</p>
          <p className="metric truncate text-[11px] text-muted">
            ID {r.externalId}
          </p>
        </div>
      ),
    },
    {
      key: "budget",
      header: "Orçamento",
      numeric: true,
      render: (r) => (r.budget > 0 ? formatCurrency(r.budget) : "—"),
    },
    {
      key: "lastUpdatedAt",
      header: "Últ. Atualização",
      render: (r) => (
        <span className="metric text-xs text-muted">
          {formatShortDate(r.lastUpdatedAt)}
        </span>
      ),
    },
    {
      key: "sales",
      header: "Vendas",
      numeric: true,
      render: (r) => formatInteger(r.sales),
    },
    {
      key: "cpa",
      header: "CPA",
      numeric: true,
      render: (r) => formatCurrency(r.cpa),
    },
    {
      key: "spend",
      header: "Gastos",
      numeric: true,
      render: (r) => formatCurrency(r.spend),
    },
    {
      key: "revenue",
      header: "Faturamento",
      numeric: true,
      render: (r) => formatCurrency(r.revenue),
    },
    {
      key: "profit",
      header: "Lucro",
      numeric: true,
      render: (r) => (
        <span
          className={
            r.profit < 0
              ? "text-negative"
              : r.profit > 0
                ? "text-positive"
                : ""
          }
        >
          {formatCurrency(r.profit)}
        </span>
      ),
    },
    {
      key: "roas",
      header: "ROAS",
      numeric: true,
      render: (r) => (
        <span
          className={
            r.spend > 0
              ? r.roas < 1
                ? "text-negative"
                : "text-positive"
              : ""
          }
        >
          {formatRoas(r.roas)}
        </span>
      ),
    },
  ];

  const trafficColumns: Column<MetaTableRow>[] = [
    {
      key: "impressions",
      header: "Impressões",
      numeric: true,
      render: (r) => formatInteger(r.impressions),
    },
    {
      key: "cpm",
      header: "CPM",
      numeric: true,
      render: (r) => formatCurrency(r.cpm),
    },
    {
      key: "linkClicks",
      header: "Cliques no link",
      numeric: true,
      render: (r) => formatInteger(r.linkClicks),
    },
    {
      key: "ctr",
      header: "CTR",
      numeric: true,
      render: (r) => formatPercent(r.ctr),
    },
    {
      key: "cpc",
      header: "CPC",
      numeric: true,
      render: (r) => formatCurrency(r.cpc),
    },
    {
      key: "pageViews",
      header: "Vis. Página",
      numeric: true,
      render: (r) => formatInteger(r.pageViews),
    },
    {
      key: "costPerPageView",
      header: "Custo p/ Vis. Pág.",
      numeric: true,
      render: (r) => formatCurrency(r.costPerPageView),
    },
  ];

  const columns = [...financialColumns, ...trafficColumns];

  const footerRow =
    rows.length > 0 ? (
      <tr className="border-t-2 border-line bg-elevated/80 text-xs font-semibold text-fg">
        <td className="h-11 px-4 pl-5" />
        <td className="h-11 px-4">
          Total ({rows.length} {rows.length === 1 ? "item" : "itens"})
        </td>
        <td className="metric h-11 px-4 text-right">
          {totals.budget > 0 ? formatCurrency(totals.budget) : "—"}
        </td>
        <td className="h-11 px-4 text-muted">—</td>
        <td className="metric h-11 px-4 text-right">
          {formatInteger(totals.sales)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatCurrency(totals.cpa)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatCurrency(totals.spend)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatCurrency(totals.revenue)}
        </td>
        <td
          className={cn(
            "metric h-11 px-4 text-right",
            totals.profit < 0
              ? "text-negative"
              : totals.profit > 0
                ? "text-positive"
                : "",
          )}
        >
          {formatCurrency(totals.profit)}
        </td>
        <td
          className={cn(
            "metric h-11 px-4 text-right",
            totals.spend > 0
              ? totals.roas < 1
                ? "text-negative"
                : "text-positive"
              : "",
          )}
        >
          {formatRoas(totals.roas)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatInteger(totals.impressions)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatCurrency(totals.cpm)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatInteger(totals.linkClicks)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatPercent(totals.ctr)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatCurrency(totals.cpc)}
        </td>
        <td className="metric h-11 px-4 text-right">
          {formatInteger(totals.pageViews)}
        </td>
        <td className="metric h-11 px-4 pr-5 text-right">
          {formatCurrency(totals.costPerPageView)}
        </td>
      </tr>
    ) : null;

  return (
    <div className="space-y-4">
      {/* Barra superior: Badge verde + timestamp + Atualizar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Badge tone="positive" className="px-2.5 py-1 text-xs">
            <CheckCircle2 className="size-3.5" /> Todas as vendas trackeadas
          </Badge>
          {showTrafficFirst && (
            <Badge tone="primary" className="px-2.5 py-1 text-xs">
              Métricas de tráfego completas habilitadas
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Clock className="size-3.5" />
            {relativeSync(lastUpdated, now)}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={exportCsv}
            disabled={rows.length === 0}
          >
            <Download /> Exportar CSV
          </Button>
          <Button
            id="meta-sync-btn"
            variant="primary"
            size="sm"
            onClick={refresh}
            disabled={refreshing}
          >
            <RefreshCw className={cn(refreshing && "animate-spin")} />
            {refreshing ? "Atualizando..." : "Atualizar"}
          </Button>
        </div>
      </div>

      {syncMessage && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs text-fg">
          {syncMessage}
        </div>
      )}

      {/* Banner informativo dispensável do Filtro de Período */}
      {!bannerDismissed && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-xs text-fg">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 size-4 shrink-0 text-[#93B4FB]" />
            <p className="leading-relaxed text-muted">
              <strong className="font-medium text-fg">Filtro de Período:</strong>{" "}
              Os gastos e métricas de entrega são filtrados por{" "}
              <span className="text-fg">
                {data.filters.from} até {data.filters.to}
              </span>{" "}
              e cruzados automaticamente com vendas aprovadas pelas UTMs (
              <code className="font-mono text-fg">utm_campaign</code>,{" "}
              <code className="font-mono text-fg">utm_medium</code> e{" "}
              <code className="font-mono text-fg">utm_content</code>).
            </p>
          </div>
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => {
              setLocalDismissed(true);
              try {
                localStorage.setItem(BANNER_KEY, "1");
              } catch {
                /* ignore */
              }
            }}
            className="grid size-6 shrink-0 place-items-center rounded-md text-muted hover:bg-elevated hover:text-fg"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Filtros */}
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="radiogroup"
            aria-label="Período de visualização"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-app p-1"
          >
            <CalendarDays className="mx-2 size-4 shrink-0 text-muted" />
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={data.filters.periodo === p.value}
                onClick={() => updateParams({ periodo: p.value })}
                className={cn(
                  "h-7 rounded-md px-3 text-xs font-medium transition-colors",
                  data.filters.periodo === p.value
                    ? "bg-primary text-white"
                    : "text-muted hover:bg-elevated hover:text-fg",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          {data.filters.periodo === "custom" && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Data inicial"
                value={data.filters.from}
                onChange={(e) =>
                  updateParams({ periodo: "custom", from: e.target.value })
                }
                className="input h-9 w-auto text-xs"
              />
              <span className="text-xs text-muted">até</span>
              <input
                type="date"
                aria-label="Data final"
                value={data.filters.to}
                onChange={(e) =>
                  updateParams({ periodo: "custom", to: e.target.value })
                }
                className="input h-9 w-auto text-xs"
              />
            </div>
          )}
        </div>

        <div className="grid gap-3 border-t border-line/70 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Nome */}
          <div>
            <label htmlFor="meta-search" className="mb-1 block text-[11px] font-medium text-muted">
              Nome da Campanha / Conjunto / Anúncio
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted" />
              <input
                id="meta-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome ou ID..."
                className="input h-9 pl-8 text-xs"
              />
            </div>
          </div>

          {/* Status */}
          <div>
            <label htmlFor="meta-status" className="mb-1 block text-[11px] font-medium text-muted">
              Status
            </label>
            <div className="relative">
              <select
                id="meta-status"
                value={data.filters.status}
                onChange={(e) => updateParams({ status: e.target.value })}
                className="input h-9 cursor-pointer appearance-none pr-8 text-xs"
              >
                <option value="all">Qualquer status</option>
                <option value="active">Ativo</option>
                <option value="paused">Pausado</option>
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted" />
            </div>
          </div>

          {/* Conta de Anúncio */}
          <div>
            <label htmlFor="meta-account" className="mb-1 block text-[11px] font-medium text-muted">
              Conta de Anúncio
            </label>
            <div className="relative">
              <select
                id="meta-account"
                value={data.filters.conta}
                onChange={(e) => updateParams({ conta: e.target.value })}
                className="input h-9 cursor-pointer appearance-none pr-8 text-xs"
              >
                <option value="all">Qualquer conta</option>
                {data.options.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted" />
            </div>
          </div>

          {/* Produto */}
          <div>
            <label htmlFor="meta-product" className="mb-1 block text-[11px] font-medium text-muted">
              Produto
            </label>
            <div className="relative">
              <select
                id="meta-product"
                value={data.filters.produto}
                onChange={(e) => updateParams({ produto: e.target.value })}
                className="input h-9 cursor-pointer appearance-none pr-8 text-xs"
              >
                <option value="all">Qualquer produto</option>
                {data.options.products.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted" />
            </div>
          </div>
        </div>
      </div>

      {/* Sub-abas + Tabela */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-3">
          <div role="tablist" aria-label="Nível Meta Ads" className="flex gap-1 overflow-x-auto">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`meta-tab-${t.id}`}
                aria-selected={tab === t.id}
                onClick={() => {
                  updateParams({ tab: t.id });
                }}
                className={cn(
                  "flex h-8 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
                  tab === t.id
                    ? "bg-primary text-white"
                    : "text-muted hover:bg-elevated hover:text-fg",
                )}
              >
                {t.label}
                <span
                  className={cn(
                    "metric rounded px-1.5 text-[11px]",
                    tab === t.id ? "bg-white/20" : "bg-elevated",
                  )}
                >
                  {data.rowsByLevel[t.id].length}
                </span>
              </button>
            ))}
          </div>
          <span className="text-xs text-muted">
            Arraste horizontalmente para ver todas as métricas
          </span>
        </div>

        <DataTable
          columns={columns}
          rows={rows}
          minWidth={1750}
          footer={footerRow}
          empty={
            <EmptyState
              icon={Plug}
              title="Nenhum dado do Meta Ads no período"
              description="Clique em “Atualizar” para sincronizar via Meta Marketing API ou importe um CSV pelo botão “Exportar / Importar” no cabeçalho."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button onClick={refresh} disabled={refreshing}>
                    <RefreshCw className={cn(refreshing && "animate-spin")} />
                    Sincronizar Meta Ads
                  </Button>
                  <Link
                    href="/integracoes"
                    className={buttonClasses({ variant: "secondary" })}
                  >
                    <Plug /> Ver integrações
                  </Link>
                </div>
              }
            />
          }
        />
      </Card>
    </div>
  );
}

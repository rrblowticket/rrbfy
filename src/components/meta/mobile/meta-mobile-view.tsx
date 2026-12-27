"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  FolderPlus,
  Inbox,
  LayoutGrid,
  Pause,
  Pencil,
  Play,
  Search,
  SlidersHorizontal,
  Smartphone,
} from "lucide-react";
import type { MetaLevel, MetaRowStatus, MetaTableRow } from "@/lib/data/meta";
import {
  META_COLUMNS_MAP,
  type MetaColumnId,
} from "../meta-columns-config";
import {
  cn,
  formatCurrency,
  formatDecimal,
  formatInteger,
  formatPercent,
} from "@/lib/utils";
import { MetaMetricsSheet } from "./meta-metrics-sheet";
import { MetaBudgetSheet } from "./meta-budget-sheet";
import { MetaStatusSheet } from "./meta-status-sheet";
import { MetaCreativePanel } from "./meta-creative-panel";

const LEVEL_TABS: { id: MetaLevel; label: string; Icon: typeof Inbox }[] = [
  { id: "campaigns", label: "Campanhas", Icon: FolderPlus },
  { id: "adsets", label: "Conjuntos", Icon: LayoutGrid },
  { id: "ads", label: "Anúncios", Icon: Smartphone },
  { id: "accounts", label: "Contas", Icon: Inbox },
];

const STATUS_PILLS: { value: "all" | MetaRowStatus; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "active", label: "Ativos" },
  { value: "paused", label: "Pausados" },
  { value: "with_issues", label: "Problemas" },
];

const RRBFY_SOURCE_METRICS = new Set<MetaColumnId>([
  "sales",
  "individualSales",
  "revenue",
  "profit",
  "roas",
  "margin",
  "roi",
  "cpa",
  "productCosts",
]);

function formatMetricValue(colId: MetaColumnId, row: MetaTableRow): string {
  switch (colId) {
    case "spend":
      return formatCurrency(row.spend);
    case "revenue":
      return formatCurrency(row.revenue);
    case "profit":
      return formatCurrency(row.profit);
    case "cpa":
      return row.cpa !== null ? formatCurrency(row.cpa) : "—";
    case "roas":
      return row.roas !== null ? `${formatDecimal(row.roas)}x` : "—";
    case "roi":
      return row.roi !== null ? formatPercent(row.roi) : "—";
    case "margin":
      return row.margin !== null ? formatPercent(row.margin) : "—";
    case "sales":
      return formatInteger(row.sales);
    case "individualSales":
      return formatInteger(row.individualSales);
    case "ic":
      return formatInteger(row.ic);
    case "cpi":
      return row.cpi !== null ? formatCurrency(row.cpi) : "—";
    case "cpc":
      return row.cpc !== null ? formatCurrency(row.cpc) : "—";
    case "ctr":
      return row.ctr !== null ? formatPercent(row.ctr) : "—";
    case "cpm":
      return row.cpm !== null ? formatCurrency(row.cpm) : "—";
    case "impressions":
      return formatInteger(row.impressions);
    case "linkClicks":
      return formatInteger(row.linkClicks);
    case "pageViews":
      return formatInteger(row.pageViews);
    case "costPerPageView":
      return row.costPerPageView !== null ? formatCurrency(row.costPerPageView) : "—";
    case "reach":
      return formatInteger(row.reach);
    case "frequency":
      return row.frequency !== null ? formatDecimal(row.frequency) : "—";
    case "conversations":
      return formatInteger(row.conversations);
    case "costPerConversation":
      return row.costPerConversation !== null ? formatCurrency(row.costPerConversation) : "—";
    case "productCosts":
      return formatCurrency(row.productCosts);
    case "budget":
      return row.budget !== null ? formatCurrency(row.budget) : "—";
    case "accountTotalSpent":
      return row.accountTotalSpent !== null ? formatCurrency(row.accountTotalSpent) : "—";
    case "accountStatus":
      return row.accountStatusLabel || "—";
    case "cardCycle":
      return row.cardCycle || "—";
    case "creditCard":
      return row.creditCard || "—";
    case "bidCap":
      return row.bidCap !== null ? formatCurrency(row.bidCap) : "—";
    case "minSpend":
      return row.minSpend !== null ? formatCurrency(row.minSpend) : "—";
    case "maxSpend":
      return row.maxSpend !== null ? formatCurrency(row.maxSpend) : "—";
    case "lastUpdatedAt":
      return row.lastUpdatedAt
        ? new Intl.DateTimeFormat("pt-BR", {
            timeZone: "America/Sao_Paulo",
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          }).format(new Date(row.lastUpdatedAt))
        : "—";
    default:
      return "—";
  }
}

function getStatusBadgeClass(status: MetaRowStatus): string {
  if (status === "active") return "border-positive/35 bg-positive/12 text-positive-bright";
  if (status === "with_issues") return "border-negative/35 bg-negative/12 text-negative";
  return "border-chart-amber/35 bg-chart-amber/12 text-chart-amber";
}

function getLevelTag(level: MetaLevel): string {
  if (level === "campaigns") return "Campanha";
  if (level === "adsets") return "Conjunto";
  if (level === "ads") return "Anúncio";
  return "Conta";
}

export function MetaMobileView({
  dashboardId,
  tab,
  rows,
  allRowsByLevel,
  visibleColumns,
  search,
  statusFilter,
  savingPrefs,
  showCreatives,
  prefsNotice,
  onToggleShowCreatives,
  onTabChange,
  onSearchChange,
  onStatusFilterChange,
  onSaveColumns,
  onRefresh,
  onStatusConfirmed,
  managementRequest,
  simulated = false,
}: {
  dashboardId: string;
  managementRequest?: typeof fetch;
  simulated?: boolean;
  tab: MetaLevel;
  rows: MetaTableRow[];
  allRowsByLevel: Record<MetaLevel, MetaTableRow[]>;
  visibleColumns: MetaColumnId[];
  search: string;
  statusFilter: "all" | MetaRowStatus;
  savingPrefs?: boolean;
  showCreatives: boolean;
  prefsNotice?: { tone: "ok" | "warn" | "error"; text: string } | null;
  onToggleShowCreatives: (next: boolean) => void;
  onTabChange: (nextTab: MetaLevel) => void;
  onSearchChange: (q: string) => void;
  onStatusFilterChange: (next: "all" | MetaRowStatus) => void;
  onSaveColumns: (columns: MetaColumnId[]) => void;
  onRefresh: () => void;
  onStatusConfirmed: (rowId: string, nextStatus: "active" | "paused") => void;
}) {
  const [drillCampaign, setDrillCampaign] = useState<MetaTableRow | null>(null);
  const [drillAdset, setDrillAdset] = useState<MetaTableRow | null>(null);

  const [metricsSheetOpen, setMetricsSheetOpen] = useState(false);
  const [budgetRow, setBudgetRow] = useState<MetaTableRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    row: MetaTableRow;
    nextStatus: "ACTIVE" | "PAUSED";
  } | null>(null);

  // Per-ad override works cleanly whether global showCreatives is true or false
  const [creativeOverrides, setCreativeOverrides] = useState<Record<string, boolean>>({});
  const [expandedMetricsCards, setExpandedMetricsCards] = useState<Record<string, boolean>>({});

  const effectiveRows = useMemo(() => {
    let list = rows;
    if (tab === "adsets" && drillCampaign) {
      list = allRowsByLevel.adsets.filter(
        (r) => r.campaignId === drillCampaign.externalId || r.campaignId === drillCampaign.id,
      );
      if (statusFilter !== "all") list = list.filter((r) => r.status === statusFilter);
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        list = list.filter((r) => r.name.toLowerCase().includes(q));
      }
    } else if (tab === "ads" && drillAdset) {
      list = allRowsByLevel.ads.filter(
        (r) => r.adsetId === drillAdset.externalId || r.adsetId === drillAdset.id,
      );
      if (statusFilter !== "all") list = list.filter((r) => r.status === statusFilter);
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        list = list.filter((r) => r.name.toLowerCase().includes(q));
      }
    }
    return list;
  }, [rows, tab, drillCampaign, drillAdset, allRowsByLevel, statusFilter, search]);

  // Preserve ALL user-selected metrics in the exact configured order (never truncate silently)
  const cardMetricColumns = useMemo(
    () => visibleColumns.filter((id) => id !== "budget" && id !== "lastUpdatedAt"),
    [visibleColumns],
  );

  const isCreativeVisible = (id: string) =>
    Object.prototype.hasOwnProperty.call(creativeOverrides, id)
      ? Boolean(creativeOverrides[id])
      : showCreatives;

  const toggleCreative = (id: string) => {
    setCreativeOverrides((prev) => {
      const current = Object.prototype.hasOwnProperty.call(prev, id)
        ? Boolean(prev[id])
        : showCreatives;
      return { ...prev, [id]: !current };
    });
  };

  return (
    <div className={cn("min-w-0 space-y-3", !simulated && "lg:hidden")}>
      {/* Level tabs */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-surface p-1">
        {LEVEL_TABS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                if (id === "campaigns") {
                  setDrillCampaign(null);
                  setDrillAdset(null);
                } else if (id === "adsets") {
                  setDrillAdset(null);
                }
                onTabChange(id);
              }}
              className={cn(
                "flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium transition-colors",
                active
                  ? "bg-primary text-white shadow-xs"
                  : "text-muted hover:bg-elevated hover:text-fg",
              )}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="max-w-full truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Drill-down breadcrumb */}
      {(tab === "adsets" && drillCampaign) || (tab === "ads" && drillAdset) ? (
        <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/8 px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => {
              if (tab === "ads" && drillAdset) {
                setDrillAdset(null);
                onTabChange("adsets");
              } else {
                setDrillCampaign(null);
                onTabChange("campaigns");
              }
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 font-medium text-fg"
          >
            <ChevronLeft className="size-3.5" />
            Voltar
          </button>
          <p className="min-w-0 truncate text-muted">
            {tab === "ads" && drillAdset
              ? `Conjunto: ${drillAdset.name}`
              : `Campanha: ${drillCampaign?.name}`}
          </p>
        </div>
      ) : null}

      {/* Search + Configure metrics */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={`Buscar ${getLevelTag(tab).toLowerCase()}…`}
            className="h-11 w-full rounded-xl border border-line bg-surface pr-3 pl-9 text-xs text-fg placeholder:text-muted outline-none focus:border-primary"
          />
        </div>
        <button
          type="button"
          onClick={() => setMetricsSheetOpen(true)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-medium text-fg active:scale-[0.98]"
        >
          <SlidersHorizontal className="size-4 text-primary" />
          <span>Métricas</span>
        </button>
      </div>

      {/* Quick status filter pills + Global creatives toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                onClick={() => onStatusFilterChange(pill.value)}
                className={cn(
                  "min-h-9 shrink-0 rounded-full border px-3 text-[11px] font-medium transition-colors",
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-line bg-surface text-muted hover:text-fg",
                )}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {tab === "ads" && (
          <button
            type="button"
            onClick={() => {
              setCreativeOverrides({});
              onToggleShowCreatives(!showCreatives);
            }}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium text-muted hover:text-fg"
          >
            {showCreatives ? (
              <>
                <EyeOff className="size-3.5" />
                Ocultar
              </>
            ) : (
              <>
                <Eye className="size-3.5" />
                Criativos
              </>
            )}
          </button>
        )}
      </div>

      {prefsNotice && (
        <div
          role="status"
          className={cn(
            "rounded-xl border px-3 py-2 text-[11px]",
            prefsNotice.tone === "ok"
              ? "border-positive/35 bg-positive/10 text-positive-bright"
              : prefsNotice.tone === "warn"
                ? "border-chart-amber/35 bg-chart-amber/10 text-chart-amber"
                : "border-negative/35 bg-negative/10 text-negative",
          )}
        >
          {prefsNotice.text}
        </div>
      )}

      {/* Cards list */}
      {effectiveRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface/50 px-4 py-10 text-center">
          <AlertTriangle className="mx-auto size-6 text-muted" />
          <p className="mt-2 text-sm font-medium text-fg">
            Nenhum item encontrado
          </p>
          <p className="mt-1 text-xs text-muted">
            Ajuste os filtros ou clique em atualizar no topo para sincronizar com a Meta.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {effectiveRows.map((row) => {
            const isActive = row.status === "active";
            const isCreativeOpen = tab === "ads" && isCreativeVisible(row.id);
            const canEditBudget =
              tab === "campaigns"
                ? row.budgetType === "CBO" && row.budget !== null
                : tab === "adsets"
                  ? row.budgetType === "ABO" && row.budget !== null
                  : false;

            return (
              <li
                key={row.id}
                className="min-w-0 rounded-2xl border border-line bg-surface p-3 shadow-sm sm:p-3.5"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted uppercase">
                        {getLevelTag(tab)}
                      </span>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          getStatusBadgeClass(row.status),
                        )}
                      >
                        {row.statusLabelPtBr ||
                          (row.status === "active"
                            ? "Ativo"
                            : row.status === "with_issues"
                              ? "Com problema"
                              : "Pausado")}
                      </span>
                    </div>
                    <h3 className="mt-1.5 line-clamp-2 text-sm font-semibold text-fg">
                      {row.name}
                    </h3>
                    {row.accountName && (
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        Conta: {row.accountName}
                      </p>
                    )}
                  </div>
                </div>

                {/* Budget ownership clarity */}
                {(tab === "campaigns" || tab === "adsets") && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-line/70 bg-app/60 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      {tab === "campaigns" && row.budgetType === "ABO" ? (
                        <p className="text-[11px] text-muted">
                          Orçamento gerenciado nos conjuntos (ABO)
                        </p>
                      ) : tab === "adsets" && row.budgetType === "CBO" ? (
                        <p className="text-[11px] text-muted">
                          Orçamento gerenciado pela campanha (CBO)
                        </p>
                      ) : row.budget !== null ? (
                        <p className="flex items-center gap-1.5">
                          <span className="text-muted">
                            {row.budgetType ? `${row.budgetType} · ` : ""}Orçamento:
                          </span>
                          <span className="metric font-semibold text-fg">
                            {formatCurrency(row.budget)}
                          </span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-muted">
                          Nível de orçamento não identificado
                        </p>
                      )}
                    </div>
                    {canEditBudget && (
                      <button
                        type="button"
                        onClick={() => setBudgetRow(row)}
                        className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg border border-primary/40 bg-primary/12 px-2.5 text-[11px] font-semibold text-primary active:scale-95"
                      >
                        <Pencil className="size-3" />
                        Alterar
                      </button>
                    )}
                  </div>
                )}

                {/* Customizable 2/3-col metric grid — NEVER drops metrics silently */}
                {cardMetricColumns.length > 0 && (() => {
                  const isExpanded = Boolean(expandedMetricsCards[row.id]);
                  const hasMore = cardMetricColumns.length > 6;
                  const displayedMetrics =
                    hasMore && !isExpanded ? cardMetricColumns.slice(0, 6) : cardMetricColumns;
                  return (
                    <div className="mt-3 space-y-2">
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {displayedMetrics.map((colId) => {
                          const def = META_COLUMNS_MAP.get(colId);
                          if (!def) return null;
                          const isRrbfy = RRBFY_SOURCE_METRICS.has(colId);
                          const valueStr = formatMetricValue(colId, row);
                          const profitClass =
                            colId === "profit"
                              ? row.profit > 0
                                ? "text-positive-bright"
                                : row.profit < 0
                                  ? "text-negative"
                                  : "text-fg"
                              : colId === "roas" && row.roas !== null
                                ? row.roas >= 2
                                  ? "text-positive-bright"
                                  : row.roas < 1
                                    ? "text-negative"
                                    : "text-fg"
                                : "text-fg";
                          return (
                            <div
                              key={colId}
                              className="rounded-xl border border-line/60 bg-elevated/35 px-2.5 py-2"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[10px] font-medium text-muted uppercase">
                                  {def.header}
                                </span>
                                {isRrbfy && (
                                  <span
                                    title="Confirmado via RRBfy/Checkout"
                                    className="size-1.5 shrink-0 rounded-full bg-primary"
                                  />
                                )}
                              </div>
                              <p className={cn("metric mt-0.5 break-words text-xs font-semibold", profitClass)}>
                                {valueStr}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      {hasMore && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMetricsCards((prev) => ({
                              ...prev,
                              [row.id]: !isExpanded,
                            }))
                          }
                          className="w-full rounded-lg border border-line/70 bg-app/50 py-1.5 text-[11px] font-medium text-muted hover:text-fg"
                        >
                          {isExpanded
                            ? "Recolher métricas"
                            : `Ver todas as métricas (${cardMetricColumns.length})`}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Actions footer */}
                {tab !== "accounts" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/60 pt-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setStatusTarget({
                          row,
                          nextStatus: isActive ? "PAUSED" : "ACTIVE",
                        })
                      }
                      className={cn(
                        "inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold active:scale-[0.98]",
                        isActive
                          ? "border-chart-amber/35 bg-chart-amber/10 text-chart-amber"
                          : "border-positive/35 bg-positive/10 text-positive-bright",
                      )}
                    >
                      {isActive ? (
                        <>
                          <Pause className="size-3.5" />
                          Pausar
                        </>
                      ) : (
                        <>
                          <Play className="size-3.5" />
                          Reativar
                        </>
                      )}
                    </button>

                    {(tab === "campaigns" || tab === "adsets") && (
                      <button
                        type="button"
                        onClick={() => {
                          if (tab === "campaigns") {
                            setDrillCampaign(row);
                            setDrillAdset(null);
                            onTabChange("adsets");
                          } else {
                            setDrillAdset(row);
                            onTabChange("ads");
                          }
                        }}
                        className="inline-flex min-h-10 flex-1 items-center justify-center gap-1 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg active:scale-[0.98]"
                      >
                        {tab === "campaigns" ? "Ver conjuntos" : "Ver anúncios"}
                        <ChevronRight className="size-3.5" />
                      </button>
                    )}

                    {tab === "ads" && (
                      <button
                        type="button"
                        onClick={() => toggleCreative(row.id)}
                        className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-elevated px-3 text-xs font-semibold text-fg active:scale-[0.98]"
                      >
                        {isCreativeOpen ? (
                          <>
                            <EyeOff className="size-3.5" />
                            Ocultar criativo
                          </>
                        ) : (
                          <>
                            <Eye className="size-3.5" />
                            Visualizar criativo
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}

                {isCreativeOpen && (
                  <MetaCreativePanel
                    key={row.externalId || row.id}
                    adId={row.externalId || row.id}
                    accountRecordId={row.accountId}
                    externalAccountId={row.externalAccountId}
                    dashboardId={dashboardId}
                    managementRequest={managementRequest}
                    simulated={simulated}
                    onHide={() => {
                      setCreativeOverrides((prev) => ({ ...prev, [row.id]: false }));
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Sheets */}
      <MetaMetricsSheet
        key={metricsSheetOpen ? `metrics-${tab}` : "metrics-closed"}
        open={metricsSheetOpen}
        level={tab}
        selectedColumns={visibleColumns}
        saving={savingPrefs}
        onClose={() => setMetricsSheetOpen(false)}
        onSave={(cols) => {
          onSaveColumns(cols);
          setMetricsSheetOpen(false);
        }}
      />

      <MetaBudgetSheet
        key={budgetRow ? `budget-${budgetRow.id}` : "budget-closed"}
        row={budgetRow}
        level={tab}
        dashboardId={dashboardId}
        managementRequest={managementRequest}
        simulated={simulated}
        onClose={() => setBudgetRow(null)}
        onConfirmed={() => onRefresh()}
      />

      <MetaStatusSheet
        key={statusTarget ? `status-${statusTarget.row.id}-${statusTarget.nextStatus}` : "status-closed"}
        target={statusTarget}
        level={tab}
        dashboardId={dashboardId}
        managementRequest={managementRequest}
        simulated={simulated}
        onClose={() => setStatusTarget(null)}
        onConfirmed={(rowId, nextStatus) => {
          onStatusConfirmed(rowId, nextStatus);
        }}
      />
    </div>
  );
}

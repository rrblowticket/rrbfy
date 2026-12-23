"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  Eye,
  Film,
  Image as ImageIcon,
  Layers,
  PauseCircle,
  SlidersHorizontal,
} from "lucide-react";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { classifyOperationalStatus } from "@/lib/meta/ad-status";
import type {
  CreativeDiagnosticRow,
  CreativeTableTotals,
} from "@/lib/diagnostico/v2";
import { cn, formatInteger } from "@/lib/utils";

export type CreativeSortKey =
  | "adName"
  | "spend"
  | "cpm"
  | "ctrLink"
  | "cpcLink"
  | "visits"
  | "reportedPurchases";

export type SortDirection = "asc" | "desc";

function fmtBrl2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtPct2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function StatusDot({ row }: { row: CreativeDiagnosticRow }) {
  const op = classifyOperationalStatus(row.effectiveStatus, row.effectiveStatus);
  if (op.isArchived) {
    return (
      <Badge tone="neutral" className="px-1.5 py-0 text-[10px]">
        {op.labelPtBr}
      </Badge>
    );
  }
  if (!op.isActive) {
    return (
      <Badge tone="warning" className="px-1.5 py-0 text-[10px]">
        <PauseCircle className="size-2.5" /> {op.labelPtBr}
      </Badge>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-positive/30 bg-positive/10 px-1.5 py-0 text-[10px] font-medium text-positive">
      <span className="size-1.5 rounded-full bg-positive" aria-hidden="true" /> Ativo
    </span>
  );
}

function CreativeThumb({ row }: { row: CreativeDiagnosticRow }) {
  if (row.thumbnailUrl) {
    return (
      <img
        src={row.thumbnailUrl}
        alt=""
        className="size-7 shrink-0 rounded border border-line object-cover bg-elevated"
        loading="lazy"
      />
    );
  }
  return (
    <span
      className="flex size-7 shrink-0 items-center justify-center rounded border border-line bg-elevated/80 text-muted"
      aria-hidden="true"
    >
      {row.creativeFormat === "video" ? (
        <Film className="size-3.5 text-primary" />
      ) : (
        <ImageIcon className="size-3.5 text-chart-amber" />
      )}
    </span>
  );
}

export function DiagnosticoCreativesTable({
  creatives,
  totals,
  emptyActiveState,
  campaignOnlyRowsCount,
  cpaTarget,
  hasLastActivePeriod,
  onSelectCreative,
  onIncludePaused,
  onIncludeArchived,
  onGoLastActivePeriod,
  onOpenLimits,
}: {
  creatives: CreativeDiagnosticRow[];
  totals: CreativeTableTotals;
  emptyActiveState: {
    isEmptyActive: boolean;
    pausedAdsAvailableCount: number;
    archivedAdsAvailableCount: number;
    hasHistoricalDelivery: boolean;
  };
  campaignOnlyRowsCount: number;
  cpaTarget: number | null;
  hasLastActivePeriod: boolean;
  onSelectCreative: (creative: CreativeDiagnosticRow, triggerEl: HTMLElement | null) => void;
  onIncludePaused: () => void;
  onIncludeArchived?: () => void;
  onGoLastActivePeriod: () => void;
  onOpenLimits: () => void;
}) {
  const [sortKey, setSortKey] = useState<CreativeSortKey>("spend");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");

  function toggleSort(nextKey: CreativeSortKey) {
    if (sortKey === nextKey) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "adName" ? "asc" : "desc");
    }
  }

  const sortedCreatives = useMemo(() => {
    const copy = [...creatives];
    copy.sort((a, b) => {
      if (sortKey === "adName") {
        const cmp = a.adName.localeCompare(b.adName, "pt-BR");
        return sortDir === "asc" ? cmp : -cmp;
      }
      const av = a[sortKey];
      const bv = b[sortKey];
      const aNull = av === null || av === undefined || !Number.isFinite(av);
      const bNull = bv === null || bv === undefined || !Number.isFinite(bv);
      if (aNull && bNull) return a.compositeKey.localeCompare(b.compositeKey);
      if (aNull) return 1; // null always last
      if (bNull) return -1;
      const diff = Number(av) - Number(bv);
      if (diff !== 0) return sortDir === "asc" ? diff : -diff;
      return b.spendCents - a.spendCents;
    });
    return copy;
  }, [creatives, sortKey, sortDir]);

  function renderSortHeader(
    key: CreativeSortKey,
    label: string,
    titleTip?: string,
    alignRight = false,
  ) {
    const active = sortKey === key;
    const ariaSort: "ascending" | "descending" | "none" = active
      ? sortDir === "asc"
        ? "ascending"
        : "descending"
      : "none";
    return (
      <th
        scope="col"
        aria-sort={ariaSort}
        className={cn(
          "px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap select-none",
          alignRight ? "text-right" : "text-left",
        )}
        title={titleTip}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className={cn(
            "inline-flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/50",
            active && "text-fg",
          )}
        >
          <span>{label}</span>
          {active ? (
            sortDir === "asc" ? (
              <ArrowUp className="size-3 text-primary" />
            ) : (
              <ArrowDown className="size-3 text-primary" />
            )
          ) : (
            <ArrowUpDown className="size-3 opacity-45" />
          )}
        </button>
      </th>
    );
  }

  return (
    <Card id="meus-criativos-section" className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold text-fg">Meus criativos</h2>
          <Badge tone="neutral">{creatives.length} anúncio(s)</Badge>
          <span className="text-[11px] text-muted">
            Compras: <strong className="font-medium text-fg">{totals.reportedPurchasesSourceLabel}</strong>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
          <span className="hidden lg:inline">
            CTR de link • CPC de link • Visitas = visualizações da página de destino
          </span>
          {cpaTarget === null && (
            <button
              type="button"
              onClick={onOpenLimits}
              className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-[#93B4FB] hover:bg-primary/20"
            >
              <SlidersHorizontal className="size-3" /> Definir meta de custo por compra
            </button>
          )}
        </div>
      </div>

      {campaignOnlyRowsCount > 0 && creatives.length === 0 && (
        <div className="border-b border-line bg-chart-amber/8 px-4 py-3 text-xs text-fg">
          <strong className="text-chart-amber">Disponível apenas por campanha:</strong> há{" "}
          {campaignOnlyRowsCount} registro(s) agregados sem ID de anúncio individual neste período.
          Para diagnosticar criativo a criativo sem rateio artificial, sincronize a conta Meta por
          anúncio ou importe o CSV completo por anúncio.
        </div>
      )}

      {creatives.length === 0 ? (
        <div className="p-6 text-center">
          <Layers className="mx-auto size-7 text-muted/60" />
          <p className="mt-2 text-sm font-semibold text-fg">
            {emptyActiveState.pausedAdsAvailableCount > 0 ||
            emptyActiveState.archivedAdsAvailableCount > 0
              ? "Nenhum anúncio ativo encontrado neste recorte"
              : "Nenhum criativo com entrega neste recorte"}
          </p>
          <p className="mt-1 text-xs text-muted">
            {emptyActiveState.pausedAdsAvailableCount > 0
              ? `Existem ${emptyActiveState.pausedAdsAvailableCount} anúncio(s) pausado(s) com dados no período. Nada foi alterado automaticamente.`
              : emptyActiveState.archivedAdsAvailableCount > 0
                ? `Existem ${emptyActiveState.archivedAdsAvailableCount} anúncio(s) arquivado(s) ou excluído(s) com histórico no período. Nada foi apagado.`
                : "Ajuste o período ou sincronize os anúncios da conta Meta para preencher a tabela."}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {emptyActiveState.pausedAdsAvailableCount > 0 && (
              <Button variant="primary" size="sm" onClick={onIncludePaused}>
                Incluir pausados
              </Button>
            )}
            {emptyActiveState.pausedAdsAvailableCount === 0 &&
              emptyActiveState.archivedAdsAvailableCount > 0 &&
              onIncludeArchived && (
                <Button variant="primary" size="sm" onClick={onIncludeArchived}>
                  Ver arquivados / excluídos
                </Button>
              )}
            {hasLastActivePeriod && (
              <Button variant="secondary" size="sm" onClick={onGoLastActivePeriod}>
                <CalendarClock className="size-3.5" /> Ver último período com entrega
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={onOpenLimits}>
              <SlidersHorizontal className="size-3.5" /> Configurar testes e limites
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* Desktop Table: exact 9 columns in fixed initial order */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-line bg-elevated/50">
                <tr>
                  {renderSortHeader("adName", "Criativo")}
                  {renderSortHeader("spend", "Gasto", "Investimento em mídia no período", true)}
                  {renderSortHeader("cpm", "CPM", "Gasto × 1.000 / Impressões", true)}
                  {renderSortHeader("ctrLink", "CTR", "CTR de link: cliques no link / impressões", true)}
                  {renderSortHeader("cpcLink", "CPC", "CPC de link: gasto / cliques no link", true)}
                  {renderSortHeader("visits", "Visitas", "Visualizações de página de destino", true)}
                  {renderSortHeader(
                    "reportedPurchases",
                    "Compras informadas",
                    `Fonte: ${totals.reportedPurchasesSourceLabel}`,
                    true,
                  )}
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap"
                  >
                    Situação
                  </th>
                  <th
                    scope="col"
                    className="px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wide text-muted whitespace-nowrap"
                  >
                    Ver diagnóstico
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/80">
                {sortedCreatives.map((row) => {
                  const pctUsed = row.roundProgress?.pctUsed ?? null;
                  const exceeded = (row.roundProgress?.exceededAmount ?? 0) > 0;
                  return (
                    <tr
                      key={row.compositeKey}
                      onClick={(e) => {
                        const btn = e.currentTarget.querySelector<HTMLButtonElement>(
                          "button[data-open-drawer='true']",
                        );
                        onSelectCreative(row, btn ?? e.currentTarget);
                      }}
                      className="group cursor-pointer transition-colors hover:bg-elevated/45"
                    >
                      {/* 1. Criativo */}
                      <td className="max-w-[270px] px-3 py-2.5 align-middle">
                        <div className="flex items-start gap-2.5">
                          <CreativeThumb row={row} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="truncate font-semibold text-fg"
                                title={row.adName}
                              >
                                {row.adName}
                              </span>
                              <StatusDot row={row} />
                            </div>
                            {row.roundProgress && (
                              <div className="mt-1 space-y-0.5">
                                {row.roundProgress.adLimit !== null && (
                                  <div
                                    className="h-1 w-full max-w-[180px] overflow-hidden rounded-full bg-elevated"
                                    aria-hidden="true"
                                  >
                                    <div
                                      className={cn(
                                        "h-full rounded-full transition-all",
                                        exceeded
                                          ? "bg-negative"
                                          : (pctUsed ?? 0) >= 85
                                            ? "bg-chart-amber"
                                            : "bg-primary",
                                      )}
                                      style={{ width: `${Math.min(100, Math.max(2, pctUsed ?? 0))}%` }}
                                    />
                                  </div>
                                )}
                                <p className="text-[10px] leading-tight text-muted">
                                  Acumulado:{" "}
                                  <strong className="font-medium text-fg">
                                    {fmtBrl2(row.roundProgress.cumulativeSpend)}
                                  </strong>
                                  {row.roundProgress.adLimit !== null && (
                                    <>
                                      {" "}
                                      /{fmtBrl2(row.roundProgress.adLimit)} ·{" "}
                                      {exceeded ? (
                                        <span className="text-negative">
                                          Excedido {fmtBrl2(row.roundProgress.exceededAmount)}
                                        </span>
                                      ) : (
                                        <span>
                                          Saldo {fmtBrl2(row.roundProgress.remainingBalance)}
                                        </span>
                                      )}
                                    </>
                                  )}
                                  {row.roundProgress.isPartialHistory && (
                                    <span className="ml-1 text-chart-amber">• parcial</span>
                                  )}
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 2. Gasto */}
                      <td className="metric px-3 py-2.5 text-right font-semibold text-fg whitespace-nowrap">
                        {fmtBrl2(row.spend)}
                      </td>

                      {/* 3. CPM (sempre imediatamente após Gasto) */}
                      <td className="metric px-3 py-2.5 text-right text-fg whitespace-nowrap">
                        {fmtBrl2(row.cpm)}
                      </td>

                      {/* 4. CTR de link */}
                      <td className="metric px-3 py-2.5 text-right text-fg whitespace-nowrap">
                        {fmtPct2(row.ctrLink)}
                      </td>

                      {/* 5. CPC de link */}
                      <td className="metric px-3 py-2.5 text-right text-fg whitespace-nowrap">
                        {fmtBrl2(row.cpcLink)}
                      </td>

                      {/* 6. Visitas */}
                      <td className="metric px-3 py-2.5 text-right text-fg whitespace-nowrap">
                        {formatInteger(row.visits)}
                      </td>

                      {/* 7. Compras informadas */}
                      <td className="metric px-3 py-2.5 text-right font-medium text-fg whitespace-nowrap">
                        {row.reportedPurchases !== null ? String(row.reportedPurchases) : "—"}
                      </td>

                      {/* 8. Situação */}
                      <td className="px-3 py-2.5 align-middle">
                        <div className="flex flex-col items-start gap-0.5">
                          <Badge tone={row.decision.situationTone}>
                            {row.decision.situation}
                          </Badge>
                          {row.decision.preliminaryNote && (
                            <span className="text-[10px] leading-tight text-muted">
                              {row.decision.preliminaryNote}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 9. Ver diagnóstico */}
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-open-drawer="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectCreative(row, e.currentTarget);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-fg transition-colors group-hover:border-primary/50 hover:bg-primary hover:text-white focus-visible:ring-2 focus-visible:ring-primary/50"
                        >
                          <Eye className="size-3" /> Ver diagnóstico
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-line bg-elevated/60 font-semibold text-fg">
                <tr>
                  <td className="px-3 py-2.5">
                    Total ({totals.adsCount} criativo{totals.adsCount === 1 ? "" : "s"})
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {fmtBrl2(totals.spend)}
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {fmtBrl2(totals.cpm)}
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {fmtPct2(totals.ctrLink)}
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {fmtBrl2(totals.cpcLink)}
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {formatInteger(totals.visits)}
                  </td>
                  <td className="metric px-3 py-2.5 text-right whitespace-nowrap">
                    {totals.reportedPurchases !== null ? String(totals.reportedPurchases) : "—"}
                  </td>
                  <td colSpan={2} className="px-3 py-2.5 text-right text-[11px] font-normal text-muted">
                    {totals.reportedPurchasesSourceLabel}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Mobile Compact Cards: Gasto + CPM immediately on row 1, zero horizontal scroll */}
          <div className="space-y-2.5 p-3 md:hidden">
            {sortedCreatives.map((row) => (
              <div
                key={row.compositeKey}
                className="rounded-xl border border-line bg-elevated/35 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <CreativeThumb row={row} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-fg">{row.adName}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        <StatusDot row={row} />
                        <Badge tone={row.decision.situationTone}>
                          {row.decision.situation}
                        </Badge>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Gasto and CPM ALWAYS first together on mobile */}
                <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">Gasto</span>
                    <span className="metric font-semibold text-fg">{fmtBrl2(row.spend)}</span>
                  </div>
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">CPM</span>
                    <span className="metric font-semibold text-fg">{fmtBrl2(row.cpm)}</span>
                  </div>
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">CTR de link</span>
                    <span className="metric font-medium text-fg">{fmtPct2(row.ctrLink)}</span>
                  </div>
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">CPC de link</span>
                    <span className="metric font-medium text-fg">{fmtBrl2(row.cpcLink)}</span>
                  </div>
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">Visitas</span>
                    <span className="metric font-medium text-fg">{formatInteger(row.visits)}</span>
                  </div>
                  <div className="rounded-lg bg-surface/80 px-2.5 py-1.5">
                    <span className="block text-[10px] text-muted">Compras informadas</span>
                    <span className="metric font-medium text-fg">
                      {row.reportedPurchases !== null ? String(row.reportedPurchases) : "—"}
                    </span>
                  </div>
                </div>

                {row.roundProgress && (
                  <p className="mt-2 text-[11px] text-muted">
                    Acumulado do teste:{" "}
                    <strong className="text-fg">{fmtBrl2(row.roundProgress.cumulativeSpend)}</strong>
                    {row.roundProgress.adLimit !== null && (
                      <>
                        {" "}
                        / {fmtBrl2(row.roundProgress.adLimit)} · Saldo{" "}
                        {fmtBrl2(row.roundProgress.remainingBalance)}
                      </>
                    )}
                  </p>
                )}

                {row.decision.preliminaryNote && (
                  <p className="mt-1.5 text-[11px] text-muted">{row.decision.preliminaryNote}</p>
                )}

                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2.5 w-full"
                  onClick={(e) => onSelectCreative(row, e.currentTarget)}
                >
                  <Eye className="size-3.5" /> Ver diagnóstico
                </Button>
              </div>
            ))}

            {/* Mobile Totals summary */}
            <div className="rounded-xl border border-line bg-elevated/60 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-fg">
                  Total ({totals.adsCount} criativos)
                </span>
                <span className="text-[10px] text-muted">{totals.reportedPurchasesSourceLabel}</span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <div>
                  <span className="block text-[10px] text-muted">Gasto</span>
                  <span className="metric font-semibold text-fg">{fmtBrl2(totals.spend)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">CPM</span>
                  <span className="metric font-semibold text-fg">{fmtBrl2(totals.cpm)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">CTR</span>
                  <span className="metric font-medium text-fg">{fmtPct2(totals.ctrLink)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">CPC</span>
                  <span className="metric font-medium text-fg">{fmtBrl2(totals.cpcLink)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">Visitas</span>
                  <span className="metric font-medium text-fg">{formatInteger(totals.visits)}</span>
                </div>
                <div>
                  <span className="block text-[10px] text-muted">Compras</span>
                  <span className="metric font-medium text-fg">
                    {totals.reportedPurchases !== null ? String(totals.reportedPurchases) : "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

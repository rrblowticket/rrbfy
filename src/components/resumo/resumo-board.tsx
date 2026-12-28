"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Copy,
  Monitor,
  MoveDiagonal2,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { useUiPreferences } from "@/lib/ui-preferences";
import {
  WIDGET_MAP,
  useResumoEditor,
  type GridItem,
  type ResumoWidgetId,
} from "@/lib/resumo-layout";
import type { ResumoData } from "@/lib/data/resumo";
import {
  DailyGoalCard,
  KpiCard,
  ProductSalesCard,
} from "@/components/resumo/kpi-card";
import {
  ApprovalRatesCard,
  ConversionFunnelCard,
  CumulativeHourlyCard,
  HourlyProfitCard,
  HourlySalesCard,
  PaymentDonutCard,
  SalesBySourceCard,
  WeekdaySalesCard,
} from "@/components/resumo/resumo-charts";
import {
  cn,
  formatCurrency,
  formatPercent,
  formatRoas,
} from "@/lib/utils";

const COLS = 12;
const ROW_HEIGHT = 104;
const GAP = 14;
const DESKTOP_BREAKPOINT = 860;

type DragState = {
  id: ResumoWidgetId;
  mode: "move" | "resize";
  startClientX: number;
  startClientY: number;
  origItem: GridItem;
  dx: number;
  dy: number;
  previewItem: GridItem;
};

export function ResumoEditBanner() {
  const { current, dashboards } = useDashboards();
  const dashboardId = current?.id ?? "default";
  const {
    isEditing,
    cancelEditing,
    saveEditing,
    resetToDefault,
    copyLayoutFromDashboard,
  } = useResumoEditor(dashboardId);
  const [moreOpen, setMoreOpen] = useState(false);

  if (!isEditing) return null;

  const otherDashboards = dashboards.filter((d) => d.id !== current?.id);

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#3B4963] px-4 py-2.5 text-xs text-white shadow-md">
      <div className="flex flex-wrap items-center gap-2">
        <Pencil className="size-3.5 shrink-0 text-white/90" />
        <span>Você está editando esse dashboard para:</span>
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <Monitor className="size-3.5" />
          <span className="hidden lg:inline">Desktop</span><span className="lg:hidden">Resumo</span>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={resetToDefault}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white"
        >
          <RotateCcw className="size-3.5" />
          <span>Redefinir configurações</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/15"
          >
            <span>Mais</span>
            <ChevronDown className="size-3.5" />
          </button>

          {moreOpen && (
            <div className="absolute right-0 top-9 z-50 w-56 rounded-xl border border-line bg-surface p-1.5 text-fg shadow-xl">
              <p className="px-2.5 py-1 text-[10px] font-semibold tracking-wide text-muted uppercase">
                Ações de layout
              </p>
              <button
                type="button"
                onClick={() => {
                  resetToDefault();
                  setMoreOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-elevated"
              >
                <RotateCcw className="size-3.5 text-muted" />
                Restaurar padrão Utmify
              </button>
              {otherDashboards.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    copyLayoutFromDashboard(d.id);
                    setMoreOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-elevated"
                >
                  <Copy className="size-3.5 text-muted" />
                  <span className="truncate">Copiar de &quot;{d.name}&quot;</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={cancelEditing}
          className="inline-flex h-8 items-center rounded-lg border border-white/40 px-3.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
        >
          Cancelar
        </button>

        <button
          type="button"
          onClick={() => saveEditing(dashboardId)}
          className="inline-flex h-8 items-center rounded-lg bg-white px-4 text-xs font-semibold text-slate-900 shadow-sm transition-colors hover:bg-slate-100"
        >
          Salvar
        </button>
      </div>
    </div>
  );
}

export function ResumoBoard({ data }: { data: ResumoData }) {
  const { current } = useDashboards();
  const dashboardId = current?.id ?? "default";
  const { valuesHidden } = useUiPreferences();
  const {
    isEditing,
    items,
    goals,
    moveOrResizeItem,
    addWidget,
    removeWidget,
    setGoalValue,
  } = useResumoEditor(dashboardId);

  const gridRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [dropCell, setDropCell] = useState<{ x: number; y: number } | null>(null);

  const dragRef = useRef<DragState | null>(null);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0) setContainerWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isDragActive = dragState !== null;

  useEffect(() => {
    if (!isDragActive) return;

    function handlePointerMove(e: PointerEvent) {
      const prev = dragRef.current;
      if (!prev) return;
      const cw = gridRef.current?.clientWidth || containerWidth || 1000;
      const colW = (cw - GAP * (COLS - 1)) / COLS;
      const stepX = colW + GAP;
      const stepY = ROW_HEIGHT + GAP;

      const dx = e.clientX - prev.startClientX;
      const dy = e.clientY - prev.startClientY;

      let nextPreview: GridItem;
      if (prev.mode === "move") {
        const dCols = Math.round(dx / stepX);
        const dRows = Math.round(dy / stepY);
        const nextX = Math.min(COLS - prev.origItem.w, Math.max(0, prev.origItem.x + dCols));
        const nextY = Math.max(0, prev.origItem.y + dRows);
        nextPreview = { ...prev.origItem, x: nextX, y: nextY };
      } else {
        const meta = WIDGET_MAP.get(prev.origItem.id);
        const minW = meta?.minW ?? 2;
        const minH = meta?.minH ?? 1;
        const dW = Math.round(dx / stepX);
        const dH = Math.round(dy / stepY);
        const nextW = Math.min(COLS - prev.origItem.x, Math.max(minW, prev.origItem.w + dW));
        const nextH = Math.max(minH, prev.origItem.h + dH);
        nextPreview = { ...prev.origItem, w: nextW, h: nextH };
      }

      const nextDrag: DragState = {
        ...prev,
        dx,
        dy,
        previewItem: nextPreview,
      };
      dragRef.current = nextDrag;
      setDragState(nextDrag);
    }

    function handlePointerUp() {
      const currentDrag = dragRef.current;
      dragRef.current = null;
      if (currentDrag) {
        moveOrResizeItem(currentDrag.previewItem);
      }
      setDragState(null);
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [isDragActive, containerWidth, moveOrResizeItem]);

  const { kpis } = data;
  const roasNegative = kpis.spend > 0 && kpis.roas < 1;
  const profitNegative = kpis.profit < 0;
  const roiNegative = kpis.roi < 0;
  const marginNegative = kpis.margin < 0;

  function renderWidget(id: ResumoWidgetId) {
    switch (id) {
      case "goal_net_revenue":
        return (
          <DailyGoalCard
            title="Metas Diárias / Faturamento Líquido"
            current={kpis.netRevenue}
            target={goals.goal_net_revenue}
            tooltip="Acompanhamento da meta de faturamento líquido diário configurada para este dashboard."
            valuesHidden={valuesHidden}
            onUpdateTarget={(v) => setGoalValue(dashboardId, "goal_net_revenue", v)}
          />
        );
      case "goal_profit":
        return (
          <DailyGoalCard
            title="Metas Diárias / Lucro"
            current={kpis.profit}
            target={goals.goal_profit}
            tooltip="Acompanhamento da meta de lucro líquido diário configurada para este dashboard."
            valuesHidden={valuesHidden}
            onUpdateTarget={(v) => setGoalValue(dashboardId, "goal_profit", v)}
          />
        );
      case "net_revenue":
        return (
          <KpiCard
            label="Faturamento Líquido"
            value={formatCurrency(kpis.netRevenue)}
            subtext={
              kpis.approvedCount > 0
                ? `Bruto: ${formatCurrency(kpis.grossRevenue)} · ${kpis.approvedCount} ${kpis.approvedCount === 1 ? "venda" : "vendas"}`
                : undefined
            }
            tooltip="Soma do valor líquido das vendas aprovadas no período."
            valuesHidden={valuesHidden}
          />
        );
      case "spend":
        return (
          <KpiCard
            label="Gastos com anúncios"
            value={formatCurrency(kpis.spend)}
            tooltip="Investimento total registrado nas contas de anúncios no período selecionado."
            valuesHidden={valuesHidden}
          />
        );
      case "roas":
        return (
          <KpiCard
            label="ROAS"
            value={formatRoas(kpis.roas)}
            tooltip="Retorno sobre o investimento em anúncios (Faturamento Líquido ÷ Gastos com anúncios)."
            highlightNegative={roasNegative}
            valuesHidden={valuesHidden}
          />
        );
      case "profit":
        return (
          <KpiCard
            label="Lucro"
            value={formatCurrency(kpis.profit)}
            tooltip="Faturamento Líquido − Gastos com anúncios − (taxas e despesas ativas configuradas)."
            highlightNegative={profitNegative}
            valuesHidden={valuesHidden}
          />
        );
      case "sales_by_product":
        return (
          <ProductSalesCard
            items={kpis.salesByProduct}
            tooltip="Ranking de produtos vendidos no período com quantidade aprovada e participação."
            valuesHidden={valuesHidden}
          />
        );
      case "pending_sales":
        return (
          <KpiCard
            label="Vendas Pendentes"
            value={formatCurrency(kpis.pendingSales.amount)}
            subtext={
              kpis.pendingSales.count > 0
                ? `Bruto: ${formatCurrency(kpis.pendingSales.grossAmount)} · ${kpis.pendingSales.count} ${kpis.pendingSales.count === 1 ? "pedido" : "pedidos"}${kpis.pendingSales.itemsCount > kpis.pendingSales.count ? ` (${kpis.pendingSales.itemsCount} itens)` : ""}`
                : undefined
            }
            tooltip="Pedidos com status pendente (Pix ou boleto gerados e ainda não pagos)."
            valuesHidden={valuesHidden}
          />
        );
      case "roi":
        return (
          <KpiCard
            label="ROI"
            value={
              kpis.spend > 0
                ? formatRoas(1 + kpis.roi / 100)
                : formatPercent(kpis.roi)
            }
            tooltip="Retorno sobre o investimento (Lucro ÷ Gastos com anúncios)."
            highlightNegative={roiNegative}
            valuesHidden={valuesHidden}
          />
        );
      case "product_costs":
        return (
          <KpiCard
            label="Custos de Produto"
            value={formatCurrency(kpis.productCosts)}
            tooltip="Soma dos custos de produto ativos cadastrados em Taxas e Despesas."
            valuesHidden={valuesHidden}
          />
        );
      case "refunded_sales":
        return (
          <KpiCard
            label="Vendas Reembolsadas"
            value={formatCurrency(kpis.refundedSales.amount)}
            tooltip="Valor líquido dos reembolsos confirmados no período. Disputas e solicitações ainda abertas são exibidas separadamente e não entram no faturamento aprovado."
            subtext={kpis.disputedSales?.count ? `Em disputa: ${formatCurrency(kpis.disputedSales.amount)} · ${kpis.disputedSales.count} pedido(s)` : undefined}
            valuesHidden={valuesHidden}
          />
        );
      case "margin":
        return (
          <KpiCard
            label="Margem"
            value={formatPercent(kpis.margin)}
            tooltip="Margem de lucro líquido: (Lucro ÷ Faturamento Líquido) × 100."
            highlightNegative={marginNegative}
            valuesHidden={valuesHidden}
          />
        );
      case "additional_expenses":
        return (
          <KpiCard
            label="Despesas adicionais"
            value={formatCurrency(kpis.additionalExpenses)}
            tooltip="Despesas extras ativas (ferramentas, equipe, criativos) abatidas do lucro."
            valuesHidden={valuesHidden}
          />
        );
      case "sales_tax":
        return (
          <KpiCard
            label="Imposto sobre vendas"
            value={formatCurrency(kpis.salesTax)}
            tooltip="Imposto configurado sobre o faturamento das vendas aprovadas."
            valuesHidden={valuesHidden}
          />
        );
      case "refund_rate":
        return (
          <KpiCard
            label="Reembolso"
            value={formatPercent(kpis.refundRate)}
            tooltip="Percentual de pedidos reembolsados em relação ao total de pedidos."
            valuesHidden={valuesHidden}
          />
        );
      case "gateway_fees":
        return (
          <KpiCard
            label="Taxas"
            value={formatCurrency(kpis.gatewayFees)}
            tooltip="Taxas de gateway e processamento configuradas sobre as transações."
            valuesHidden={valuesHidden}
          />
        );
      case "cpa":
        return (
          <KpiCard
            label="CPA"
            value={formatCurrency(kpis.cpa)}
            tooltip="Custo por aquisição: Gastos com anúncios ÷ Vendas aprovadas."
            valuesHidden={valuesHidden}
          />
        );
      case "total_tax":
        return (
          <KpiCard
            label="Imposto total"
            value={formatCurrency(kpis.totalTax)}
            tooltip="Soma do Imposto sobre vendas com o Imposto Meta Ads."
            valuesHidden={valuesHidden}
          />
        );
      case "chargeback_rate":
        return (
          <KpiCard
            label="Chargeback"
            value={formatPercent(kpis.chargebackRate)}
            tooltip="Percentual de pedidos contestados (chargeback) sobre o total de pedidos."
            valuesHidden={valuesHidden}
          />
        );
      case "meta_tax":
        return (
          <KpiCard
            label="Imposto Meta Ads"
            value={formatCurrency(kpis.metaTax)}
            tooltip="Tributação configurada sobre o gasto em anúncios no Meta Ads."
            valuesHidden={valuesHidden}
          />
        );
      case "whatsapp_sales":
        return (
          <KpiCard
            label="Vendas via WhatsApp"
            value={formatCurrency(0)}
            subtext="0 pedidos atribuídos"
            tooltip="Vendas originadas por atendimento ou recuperação via WhatsApp."
            valuesHidden={valuesHidden}
          />
        );
      case "recurring_sales":
        return (
          <KpiCard
            label="Recorrência / Assinaturas"
            value={formatCurrency(0)}
            subtext="0 renovações no período"
            tooltip="Receita recorrente de assinaturas e renovações no período."
            valuesHidden={valuesHidden}
          />
        );
      case "conversion_funnel":
        return (
          <ConversionFunnelCard
            funnel={data.funnel}
            valuesHidden={valuesHidden}
          />
        );
      case "hourly_cumulative":
        return (
          <CumulativeHourlyCard
            data={data.hourlyCumulative}
            valuesHidden={valuesHidden}
          />
        );
      case "hourly_profit":
        return (
          <HourlyProfitCard data={data.hourlyBar} valuesHidden={valuesHidden} />
        );
      case "hourly_sales":
        return (
          <HourlySalesCard data={data.hourlyBar} valuesHidden={valuesHidden} />
        );
      case "payment_donut":
        return (
          <PaymentDonutCard
            paymentDonut={data.paymentDonut}
            valuesHidden={valuesHidden}
          />
        );
      case "sales_by_source":
        return (
          <SalesBySourceCard
            salesBySource={data.salesBySource}
            valuesHidden={valuesHidden}
          />
        );
      case "approval_rates":
        return (
          <ApprovalRatesCard
            approvalRates={data.approvalRates}
            valuesHidden={valuesHidden}
          />
        );
      case "sales_by_weekday":
        return (
          <WeekdaySalesCard
            data={data.salesByWeekday}
            valuesHidden={valuesHidden}
          />
        );
      default:
        return null;
    }
  }

  function handleStartDrag(
    e: React.PointerEvent,
    item: GridItem,
    mode: "move" | "resize",
  ) {
    if (!isEditing) return;
    if (e.button !== 0) return;

    const target = e.target as HTMLElement | null;
    if (mode === "move") {
      if (
        target?.closest(
          "button, input, select, a, [data-no-drag], [data-resize-handle]",
        )
      ) {
        return;
      }
    }

    e.preventDefault();
    e.stopPropagation();

    const initialDrag: DragState = {
      id: item.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origItem: item,
      dx: 0,
      dy: 0,
      previewItem: item,
    };
    dragRef.current = initialDrag;
    setDragState(initialDrag);
  }

  function computeDropCoords(clientX: number, clientY: number) {
    const el = gridRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const cw = rect.width || containerWidth || 1000;
    const colW = (cw - GAP * (COLS - 1)) / COLS;
    const stepX = colW + GAP;
    const stepY = ROW_HEIGHT + GAP;

    const relX = Math.max(0, clientX - rect.left);
    const relY = Math.max(0, clientY - rect.top);
    return {
      x: Math.min(COLS - 1, Math.max(0, Math.floor(relX / stepX))),
      y: Math.max(0, Math.floor(relY / stepY)),
    };
  }

  const useDesktopCanvas =
    containerWidth >= DESKTOP_BREAKPOINT ||
    (isEditing && containerWidth > 0 && typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  const colWidth =
    containerWidth > 0
      ? (containerWidth - GAP * (COLS - 1)) / COLS
      : 80;
  const maxBottomRow = items.reduce(
    (acc, item) => Math.max(acc, item.y + item.h),
    1,
  );
  const canvasHeight =
    maxBottomRow * ROW_HEIGHT +
    Math.max(0, maxBottomRow - 1) * GAP +
    (isEditing ? 140 : 0);

  const mobilePriority: ResumoWidgetId[] = ["net_revenue", "spend", "profit", "roas"];
  const isWideMobileWidget = (id: ResumoWidgetId) => {
    const category = WIDGET_MAP.get(id)?.category;
    return category === "graficos" || category === "metas";
  };
  const mobileOrder = (id: ResumoWidgetId) => {
    const priority = mobilePriority.indexOf(id);
    return priority >= 0 ? priority : isWideMobileWidget(id) ? 5 : 4;
  };
  const orderedForMobile = [...items].sort(
    (a, b) => mobileOrder(a.id) - mobileOrder(b.id) || a.y - b.y || a.x - b.x,
  );

  return (
    <div
      ref={gridRef}
      onDragOver={(e) => {
        if (!isEditing) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDropCell(computeDropCoords(e.clientX, e.clientY));
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setDropCell(null);
        }
      }}
      onDrop={(e) => {
        if (!isEditing) return;
        e.preventDefault();
        const rawId = e.dataTransfer.getData("text/rrbfy-widget") as ResumoWidgetId;
        const pos = computeDropCoords(e.clientX, e.clientY);
        setDropCell(null);
        if (rawId && WIDGET_MAP.has(rawId)) {
          addWidget(rawId, pos);
        }
      }}
      className="relative w-full"
    >
      {useDesktopCanvas ? (
        <div
          className={cn(
            "relative w-full transition-[height] duration-150",
            isEditing &&
              "rounded-xl border border-dashed border-line/70 bg-app/30",
          )}
          style={{ height: canvasHeight }}
        >
          {/* Preview de encaixe ao arrastar ou redimensionar */}
          {dragState && (
            <div
              aria-hidden
              className="pointer-events-none absolute z-10 rounded-xl border-2 border-dashed border-primary bg-primary/10 transition-all duration-75"
              style={{
                left: dragState.previewItem.x * (colWidth + GAP),
                top: dragState.previewItem.y * (ROW_HEIGHT + GAP),
                width:
                  dragState.previewItem.w * colWidth +
                  (dragState.previewItem.w - 1) * GAP,
                height:
                  dragState.previewItem.h * ROW_HEIGHT +
                  (dragState.previewItem.h - 1) * GAP,
              }}
            />
          )}

          {/* Preview ao arrastar métrica da barra lateral */}
          {dropCell && isEditing && (
            <div
              aria-hidden
              className="pointer-events-none absolute z-10 rounded-xl border-2 border-dashed border-primary bg-primary/12"
              style={{
                left: Math.min(COLS - 3, dropCell.x) * (colWidth + GAP),
                top: dropCell.y * (ROW_HEIGHT + GAP),
                width: 3 * colWidth + 2 * GAP,
                height: ROW_HEIGHT,
              }}
            />
          )}

          {items.map((item) => {
            const isDraggingThis = dragState?.id === item.id;
            const baseLeft = item.x * (colWidth + GAP);
            const baseTop = item.y * (ROW_HEIGHT + GAP);
            const baseWidth = item.w * colWidth + (item.w - 1) * GAP;
            const baseHeight = item.h * ROW_HEIGHT + (item.h - 1) * GAP;

            const left =
              isDraggingThis && dragState.mode === "move"
                ? Math.max(0, Math.min(containerWidth - baseWidth, baseLeft + dragState.dx))
                : baseLeft;
            const top =
              isDraggingThis && dragState.mode === "move"
                ? Math.max(0, baseTop + dragState.dy)
                : baseTop;
            const width =
              isDraggingThis && dragState.mode === "resize"
                ? Math.max(120, Math.min(containerWidth - baseLeft, baseWidth + dragState.dx))
                : baseWidth;
            const height =
              isDraggingThis && dragState.mode === "resize"
                ? Math.max(76, baseHeight + dragState.dy)
                : baseHeight;

            return (
              <div
                key={item.id}
                onPointerDown={(e) => handleStartDrag(e, item, "move")}
                className={cn(
                  "group/card absolute rounded-xl",
                  !isDraggingThis && "transition-all duration-150",
                  isEditing &&
                    "cursor-grab ring-[1.5px] ring-[#3B82F6] select-none active:cursor-grabbing",
                  isDraggingThis && "z-30 opacity-95 shadow-2xl",
                )}
                style={{ left, top, width, height }}
              >
                {renderWidget(item.id)}

                {isEditing && (
                  <>
                    <button
                      type="button"
                      data-no-drag
                      title="Remover métrica do painel"
                      aria-label="Remover métrica do painel"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeWidget(item.id);
                      }}
                      className="absolute top-1.5 right-1.5 z-20 grid size-5 place-items-center rounded-md bg-surface/90 text-muted opacity-0 shadow-sm ring-1 ring-line transition-opacity group-hover/card:opacity-100 hover:bg-negative hover:text-white"
                    >
                      <X className="size-3" />
                    </button>

                    <button
                      type="button"
                      data-resize-handle
                      aria-label="Redimensionar card"
                      title="Arraste para redimensionar"
                      onPointerDown={(e) => handleStartDrag(e, item, "resize")}
                      className="absolute right-1.5 bottom-1.5 z-20 grid size-5 cursor-nwse-resize place-items-center rounded text-muted transition-colors hover:text-primary"
                    >
                      <MoveDiagonal2 className="size-3.5" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div data-mobile-resumo-grid className="grid min-w-0 grid-cols-2 gap-2.5 sm:gap-3">
          {orderedForMobile.map((item) => {
            const isTallOrChart = isWideMobileWidget(item.id);
            return (
              <div
                key={item.id}
                className={cn(
                  "relative min-w-0",
                  isTallOrChart ? (WIDGET_MAP.get(item.id)?.category === "metas" ? "col-span-2 min-h-[128px]" : "col-span-2 min-h-[240px]") : "min-h-[88px]",
                )}
              >
                {renderWidget(item.id)}
                {isEditing && (
                  <button type="button" aria-label="Remover métrica do painel" onClick={() => removeWidget(item.id)} className="absolute right-1 bottom-1 grid size-8 place-items-center rounded-lg border border-line bg-surface text-negative">
                    <X className="size-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

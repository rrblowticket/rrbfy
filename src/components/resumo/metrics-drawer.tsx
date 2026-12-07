"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Plus,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import {
  RESUMO_WIDGETS,
  WIDGET_CATEGORIES,
  useResumoEditor,
  type WidgetCategory,
} from "@/lib/resumo-layout";
import { cn } from "@/lib/utils";

export function MetricsDrawer({
  dashboardId,
  onClose,
}: {
  dashboardId: string;
  onClose: () => void;
}) {
  const { items, goals, addWidget, removeWidget, setGoalValue } =
    useResumoEditor(dashboardId);

  const [expanded, setExpanded] = useState<Record<WidgetCategory, boolean>>({
    metas: true,
    geral: false,
    graficos: false,
    impostos: false,
    whatsapp: false,
    recorrencia: false,
  });

  const [openSettingId, setOpenSettingId] = useState<
    "goal_net_revenue" | "goal_profit" | null
  >(null);

  const placedIds = new Set(items.map((item) => item.id));

  function toggleCategory(cat: WidgetCategory) {
    setExpanded((prev) => ({ ...prev, [cat]: !prev[cat] }));
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-5">
        <span className="text-sm font-semibold text-fg">Métricas Disponíveis</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar painel de métricas"
          className="grid size-8 place-items-center rounded-md text-muted hover:bg-elevated hover:text-fg lg:hidden"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="space-y-1">
          {WIDGET_CATEGORIES.map((category) => {
            const isOpen = expanded[category.id];
            const widgets = RESUMO_WIDGETS.filter(
              (w) => w.category === category.id,
            );

            return (
              <div key={category.id} className="rounded-lg">
                <button
                  type="button"
                  onClick={() => toggleCategory(category.id)}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2.5 text-left text-xs font-medium text-fg transition-colors hover:bg-elevated/60"
                >
                  {isOpen ? (
                    <ChevronUp className="size-3.5 shrink-0 text-muted" />
                  ) : (
                    <ChevronDown className="size-3.5 shrink-0 text-muted" />
                  )}
                  <span className="flex-1 truncate">{category.label}</span>
                  {category.hasSettingsIcon && (
                    <Settings className="size-3.5 shrink-0 text-muted" />
                  )}
                </button>

                {isOpen && (
                  <div className="space-y-2 px-1.5 pt-1 pb-3">
                    {widgets.map((widget) => {
                      const isPlaced = placedIds.has(widget.id);
                      const isGoal =
                        widget.id === "goal_net_revenue" ||
                        widget.id === "goal_profit";
                      const goalKey =
                        widget.id === "goal_net_revenue"
                          ? "goal_net_revenue"
                          : widget.id === "goal_profit"
                            ? "goal_profit"
                            : null;

                      return (
                        <div
                          key={widget.id}
                          draggable={!isPlaced}
                          onDragStart={(e) => {
                            if (isPlaced) return;
                            e.dataTransfer.setData("text/rrbfy-widget", widget.id);
                            e.dataTransfer.effectAllowed = "copy";
                          }}
                          className={cn(
                            "rounded-lg border border-dashed p-3 transition-colors",
                            isPlaced
                              ? "border-primary/40 bg-primary/8"
                              : "cursor-grab border-line bg-elevated/40 hover:border-primary active:cursor-grabbing",
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-start gap-1.5">
                              {!isPlaced && (
                                <GripVertical className="mt-0.5 size-3.5 shrink-0 text-muted" />
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (!isPlaced) addWidget(widget.id);
                                }}
                                disabled={isPlaced}
                                className={cn(
                                  "text-left text-xs leading-snug font-medium",
                                  isPlaced
                                    ? "text-muted"
                                    : "text-fg hover:text-primary",
                                )}
                              >
                                {widget.title}
                              </button>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {widget.hasSettings && goalKey && (
                                <button
                                  type="button"
                                  title="Configurar valor da meta"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenSettingId((prev) =>
                                      prev === goalKey ? null : goalKey,
                                    );
                                  }}
                                  className="grid size-6 place-items-center rounded text-muted transition-colors hover:bg-elevated hover:text-fg"
                                >
                                  <Settings className="size-3.5" />
                                </button>
                              )}

                              {isPlaced ? (
                                <button
                                  type="button"
                                  title="Remover do painel"
                                  onClick={() => removeWidget(widget.id)}
                                  className="grid size-6 place-items-center rounded text-muted transition-colors hover:bg-negative/15 hover:text-negative"
                                >
                                  <Trash2 className="size-3.5" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title="Adicionar ao painel"
                                  onClick={() => addWidget(widget.id)}
                                  className="grid size-6 place-items-center rounded text-primary transition-colors hover:bg-primary/15"
                                >
                                  <Plus className="size-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isPlaced && (
                            <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-primary">
                              <Check className="size-3" /> No painel
                            </p>
                          )}

                          {isGoal && goalKey && openSettingId === goalKey && (
                            <div
                              className="mt-2.5 border-t border-line/70 pt-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <label className="mb-1 block text-[10px] font-medium text-muted">
                                Meta diária (R$)
                              </label>
                              <input
                                type="number"
                                min={1}
                                step={50}
                                value={goals[goalKey]}
                                onChange={(e) =>
                                  setGoalValue(
                                    dashboardId,
                                    goalKey,
                                    Number(e.target.value),
                                  )
                                }
                                className="input metric h-8 px-2 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

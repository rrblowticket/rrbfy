"use client";

import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Info, Settings } from "lucide-react";
import type { ProductSaleItem } from "@/lib/data/resumo";
import { cn, formatCurrency, formatInteger, formatPercent } from "@/lib/utils";

export type KpiTone =
  | "default"
  | "positive"
  | "negative"
  | "primary"
  | "warning"
  | "lilac";

const valueColor: Record<KpiTone, string> = {
  default: "text-fg",
  positive: "text-positive",
  negative: "text-negative",
  primary: "text-fg",
  warning: "text-fg",
  lilac: "text-fg",
};

function CardTooltip({
  label,
  tooltip,
  danger,
}: {
  label: string;
  tooltip: string;
  danger?: boolean;
}) {
  return (
    <span className="group/tip relative inline-flex shrink-0">
      <button
        type="button"
        data-no-drag
        aria-label={`Explicação: ${label}`}
        className={cn(
          "grid size-4 place-items-center rounded-full transition-colors focus:outline-none",
          danger
            ? "text-negative/90 hover:text-negative"
            : "text-muted/75 hover:text-fg",
        )}
      >
        <Info className="size-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible fixed inset-x-3 bottom-20 z-50 mt-2 w-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:bottom-auto sm:w-56 rounded-lg border border-line bg-elevated px-2.5 py-2 text-[11px] leading-relaxed font-normal text-fg opacity-0 shadow-xl transition-opacity group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100"
      >
        {tooltip}
      </span>
    </span>
  );
}

export function KpiCard({
  label,
  value,
  tooltip,
  tone = "default",
  subtext,
  colorValue = false,
  highlightNegative = false,
  valuesHidden = false,
}: {
  label: string;
  value: string;
  tooltip: string;
  icon?: LucideIcon;
  tone?: KpiTone;
  subtext?: string;
  colorValue?: boolean;
  highlightNegative?: boolean;
  valuesHidden?: boolean;
}) {
  return (
    <div className="card relative flex h-full min-w-0 flex-col justify-between px-2.5 py-2.5 sm:px-4 sm:py-3.5 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            "min-w-0 break-words text-[11px] font-medium sm:truncate sm:text-xs",
            highlightNegative ? "text-negative" : "text-muted",
          )}
        >
          {label}
        </span>
        <CardTooltip label={label} tooltip={tooltip} danger={highlightNegative} />
      </div>

      <div className="mt-1.5">
        <p
          className={cn(
            "metric break-words text-[clamp(0.9rem,4.4vw,1.15rem)] font-bold tracking-tight sm:truncate sm:text-[22px]",
            highlightNegative
              ? "text-negative"
              : colorValue
                ? valueColor[tone]
                : "text-fg",
          )}
        >
          {valuesHidden ? "••••" : value}
        </p>
        {subtext && (
          <p className="metric mt-0.5 break-words text-[10px] text-muted sm:truncate sm:text-[11px]">
            {valuesHidden ? "••••" : subtext}
          </p>
        )}
      </div>
    </div>
  );
}

export function ProductSalesCard({
  items,
  tooltip,
  valuesHidden = false,
}: {
  items: ProductSaleItem[];
  tooltip: string;
  valuesHidden?: boolean;
}) {
  const totalCount = items.reduce((acc, item) => acc + item.count, 0);
  const r = 7;
  const circumference = 2 * Math.PI * r;

  return (
    <div className="card relative flex h-full flex-col p-4 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-2">
        <span className="truncate text-sm font-medium text-fg">
          Vendas por Produto
        </span>
        <CardTooltip label="Vendas por Produto" tooltip={tooltip} />
      </div>

      {items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center text-center">
          <p className="text-xs text-muted">Nenhuma venda registrada no período.</p>
        </div>
      ) : (
        <ul className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1">
          {items.map((p) => {
            const sharePct = totalCount > 0 ? (p.count / totalCount) * 100 : 0;
            const dashOffset =
              circumference - (Math.min(100, sharePct) / 100) * circumference;

            return (
              <li
                key={p.name}
                className="flex items-center justify-between gap-3 text-xs"
              >
                <span className="truncate font-medium text-muted" title={p.name}>
                  {p.name}
                </span>
                <span className="metric flex shrink-0 items-center gap-2">
                  <span className="font-semibold text-fg">
                    {valuesHidden ? "•" : formatInteger(p.count)}
                  </span>
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    aria-hidden
                    className="-rotate-90 shrink-0"
                  >
                    <circle
                      cx="10"
                      cy="10"
                      r={r}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.75"
                      className="text-line"
                    />
                    <circle
                      cx="10"
                      cy="10"
                      r={r}
                      fill="none"
                      stroke="var(--color-primary)"
                      strokeWidth="2.75"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={valuesHidden ? circumference : dashOffset}
                    />
                  </svg>
                  <span className="w-12 text-right font-semibold text-fg">
                    {valuesHidden ? "••%" : `${sharePct.toFixed(1)}%`}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function DailyGoalCard({
  title,
  current,
  target,
  tooltip,
  valuesHidden = false,
  onUpdateTarget,
}: {
  title: string;
  current: number;
  target: number;
  tooltip: string;
  valuesHidden?: boolean;
  onUpdateTarget: (nextTarget: number) => void;
}) {
  const [editingGoal, setEditingGoal] = useState(false);
  const [draft, setDraft] = useState(String(target));
  const safeTarget = Math.max(1, target);
  const pct = Math.max(0, Math.min(100, (current / safeTarget) * 100));

  function handleSave() {
    const parsed = Number(draft);
    if (Number.isFinite(parsed) && parsed > 0) {
      onUpdateTarget(parsed);
    }
    setEditingGoal(false);
  }

  return (
    <div className="card relative flex h-full flex-col justify-between p-4 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted">{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-no-drag
            title="Definir valor da meta"
            onClick={() => {
              setDraft(String(target));
              setEditingGoal((v) => !v);
            }}
            className="grid size-5 place-items-center rounded text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <Settings className="size-3.5" />
          </button>
          <CardTooltip label={title} tooltip={tooltip} />
        </div>
      </div>

      {editingGoal ? (
        <div className="mt-2 flex items-center gap-2" data-no-drag>
          <input
            type="number"
            min={1}
            step={50}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="input metric h-8 text-xs"
            aria-label="Valor da meta em reais"
          />
          <button
            type="button"
            onClick={handleSave}
            className="h-8 shrink-0 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-primary-hover"
          >
            OK
          </button>
        </div>
      ) : (
        <div className="mt-2 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={cn(
                "metric text-lg font-bold",
                current < 0 ? "text-negative" : "text-fg",
              )}
            >
              {valuesHidden ? "R$ ••••" : formatCurrency(current)}
            </span>
            <span className="metric text-xs text-muted">
              de {valuesHidden ? "R$ ••••" : formatCurrency(safeTarget)} (
              {valuesHidden ? "••%" : formatPercent(pct)})
            </span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className={cn(
                "h-full rounded-full transition-all duration-500",
                pct >= 100 ? "bg-positive" : "bg-primary",
              )}
              style={{ width: `${valuesHidden ? 0 : pct}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

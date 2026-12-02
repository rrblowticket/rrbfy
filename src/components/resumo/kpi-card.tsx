import type { LucideIcon } from "lucide-react";
import { Info, Package } from "lucide-react";
import type { ProductSaleItem } from "@/lib/data/resumo";
import { cn, formatCurrency, formatInteger } from "@/lib/utils";

export type KpiTone =
  | "default"
  | "positive"
  | "negative"
  | "primary"
  | "warning"
  | "lilac";

const iconBg: Record<KpiTone, string> = {
  default: "bg-elevated text-muted",
  positive: "bg-positive/12 text-positive",
  negative: "bg-negative/12 text-negative",
  primary: "bg-primary/15 text-[#93B4FB]",
  warning: "bg-chart-amber/12 text-chart-amber",
  lilac: "bg-chart-lilac/12 text-chart-lilac",
};

const valueColor: Record<KpiTone, string> = {
  default: "text-fg",
  positive: "text-positive",
  negative: "text-negative",
  primary: "text-fg",
  warning: "text-fg",
  lilac: "text-fg",
};

export function KpiCard({
  label,
  value,
  tooltip,
  icon: Icon,
  tone = "default",
  subtext,
  colorValue = false,
}: {
  label: string;
  value: string;
  tooltip: string;
  icon: LucideIcon;
  tone?: KpiTone;
  subtext?: string;
  colorValue?: boolean;
}) {
  return (
    <div className="card relative flex flex-col justify-between p-4 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-medium text-muted">{label}</span>
          <span className="group/tip relative inline-flex shrink-0">
            <button
              type="button"
              aria-label={`Explicação: ${label}`}
              className="grid size-4 place-items-center rounded-full text-muted/70 transition-colors hover:text-fg focus:outline-none"
            >
              <Info className="size-3.5" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-2 w-56 -translate-x-1/2 rounded-lg border border-line bg-elevated px-2.5 py-2 text-[11px] leading-relaxed font-normal text-fg opacity-0 shadow-xl transition-opacity group-hover/tip:visible group-hover/tip:opacity-100 group-focus-within/tip:visible group-focus-within/tip:opacity-100"
            >
              {tooltip}
            </span>
          </span>
        </div>
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", iconBg[tone])}>
          <Icon className="size-3.5" />
        </span>
      </div>

      <div className="mt-2.5">
        <p
          className={cn(
            "metric truncate text-xl font-semibold tracking-tight sm:text-2xl",
            colorValue ? valueColor[tone] : "text-fg",
          )}
        >
          {value}
        </p>
        {subtext && <p className="metric mt-1 truncate text-xs text-muted">{subtext}</p>}
      </div>
    </div>
  );
}

export function ProductSalesCard({
  items,
  tooltip,
}: {
  items: ProductSaleItem[];
  tooltip: string;
}) {
  return (
    <div className="card relative flex flex-col p-4 transition-colors hover:border-[#36414f]">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-medium text-muted">
            Vendas por Produto
          </span>
          <span className="group/tip relative inline-flex shrink-0">
            <button
              type="button"
              aria-label="Explicação: Vendas por Produto"
              className="grid size-4 place-items-center rounded-full text-muted/70 transition-colors hover:text-fg focus:outline-none"
            >
              <Info className="size-3.5" />
            </button>
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-2 w-56 -translate-x-1/2 rounded-lg border border-line bg-elevated px-2.5 py-2 text-[11px] leading-relaxed font-normal text-fg opacity-0 shadow-xl transition-opacity group-hover/tip:visible group-hover/tip:opacity-100"
            >
              {tooltip}
            </span>
          </span>
        </div>
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-positive/12 text-positive">
          <Package className="size-3.5" />
        </span>
      </div>

      {items.length === 0 ? (
        <p className="mt-3 text-xs text-muted">Nenhuma venda registrada no período.</p>
      ) : (
        <ul className="mt-2.5 max-h-24 space-y-1.5 overflow-y-auto pr-1">
          {items.slice(0, 4).map((p) => (
            <li
              key={p.name}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span className="truncate text-fg">{p.name}</span>
              <span className="metric shrink-0 text-muted">
                <strong className="font-semibold text-positive">
                  {formatInteger(p.count)}
                </strong>{" "}
                · {formatCurrency(p.revenue)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

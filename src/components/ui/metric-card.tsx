import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type MetricTone = "default" | "positive" | "negative" | "primary" | "warning" | "lilac";

const iconTones: Record<MetricTone, string> = {
  default: "text-muted bg-elevated",
  positive: "text-positive bg-positive/10",
  negative: "text-negative bg-negative/10",
  primary: "text-[#93B4FB] bg-primary/15",
  warning: "text-chart-amber bg-chart-amber/10",
  lilac: "text-chart-lilac bg-chart-lilac/10",
};

const valueTones: Record<MetricTone, string> = {
  default: "text-fg",
  positive: "text-positive",
  negative: "text-negative",
  primary: "text-fg",
  warning: "text-fg",
  lilac: "text-fg",
};

export function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "default",
  hint,
  className,
  colorValue = false,
}: {
  label: string;
  value: string;
  icon?: LucideIcon;
  tone?: MetricTone;
  hint?: ReactNode;
  className?: string;
  /** Color the value itself with the tone (e.g., profit/loss). */
  colorValue?: boolean;
}) {
  return (
    <div className={cn("card group p-4 transition-colors hover:border-[#36414f]", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium text-muted">{label}</span>
        {Icon && (
          <span className={cn("grid size-7 place-items-center rounded-md", iconTones[tone])}>
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      <div
        className={cn(
          "metric mt-2 truncate text-xl font-semibold tracking-tight sm:text-2xl",
          colorValue ? valueTones[tone] : "text-fg",
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 truncate text-xs text-muted">{hint}</div>}
    </div>
  );
}

"use client";

import { useState, type ReactNode } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import type { DateRangePreset } from "@/lib/types/analytics";
import { cn } from "@/lib/utils";

export const DATE_PRESETS: { value: Exclude<DateRangePreset, "custom">; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last_7d", label: "7 dias" },
  { value: "last_30d", label: "30 dias" },
  { value: "this_month", label: "Este mês" },
  { value: "last_month", label: "Mês passado" },
];

export function SelectField({
  id,
  label,
  options,
  defaultValue,
  className,
}: {
  id: string;
  label: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  className?: string;
}) {
  return (
    <label htmlFor={id} className={cn("relative block min-w-[160px]", className)}>
      <span className="sr-only">{label}</span>
      <select
        id={id}
        defaultValue={defaultValue ?? options[0]?.value}
        className="input h-9 cursor-pointer appearance-none pr-8"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" />
    </label>
  );
}

/**
 * Period + filter toolbar. Etapa 2: lift `preset` into the URL
 * (?periodo=last_7d) so Server Components can fetch the right range.
 */
export function FilterBar({
  children,
  defaultPreset = "today",
  onPresetChange,
}: {
  children?: ReactNode;
  defaultPreset?: DateRangePreset;
  onPresetChange?: (p: DateRangePreset) => void;
}) {
  const [preset, setPreset] = useState<DateRangePreset>(defaultPreset);

  return (
    <div className="mb-6 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
      <div
        role="radiogroup"
        aria-label="Período"
        className="flex w-full items-center gap-1 overflow-x-auto rounded-lg border border-line bg-surface p-1 xl:w-auto"
      >
        <CalendarDays className="mx-2 size-4 shrink-0 text-muted" />
        {DATE_PRESETS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={preset === p.value}
            onClick={() => {
              setPreset(p.value);
              onPresetChange?.(p.value);
            }}
            className={cn(
              "h-7 shrink-0 rounded-md px-3 text-xs font-medium transition-colors",
              preset === p.value
                ? "bg-primary text-white shadow-sm"
                : "text-muted hover:bg-elevated hover:text-fg",
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

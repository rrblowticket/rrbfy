"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronDown, Filter, X } from "lucide-react";
import type { ResumoFilters, ResumoPeriod } from "@/lib/data/resumo";
import { cn } from "@/lib/utils";

const PERIODS: { value: ResumoPeriod; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last_7d", label: "Últimos 7 dias" },
  { value: "this_month", label: "Este mês" },
  { value: "custom", label: "Personalizado" },
];

const PLATFORM_LABELS: Record<string, string> = {
  hotmart: "Hotmart",
  kiwify: "Kiwify",
  kirvano: "Kirvano",
  cakto: "Cakto",
  mercadopago: "Mercado Pago",
};

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="min-w-[155px] flex-1 sm:flex-initial">
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-muted">
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="input h-9 cursor-pointer appearance-none pr-8 text-xs"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted" />
      </div>
    </div>
  );
}

export function ResumoFilterBar({
  filters,
  options,
}: {
  filters: ResumoFilters;
  options: {
    accounts: { id: string; name: string; platform: string }[];
    sources: string[];
    platforms: string[];
    products: string[];
  };
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function update(patch: Partial<Record<keyof ResumoFilters, string>>) {
    const params = new URLSearchParams(searchParams.toString());
    Object.entries(patch).forEach(([k, v]) => {
      if (!v || v === "all") {
        params.delete(k);
      } else {
        params.set(k, v);
      }
    });
    if (patch.periodo && patch.periodo !== "custom") {
      params.delete("from");
      params.delete("to");
    }
    const qs = params.toString();
    router.push(qs ? `/resumo?${qs}` : "/resumo");
  }

  const hasCustomFilters =
    filters.conta !== "all" ||
    filters.fonte !== "all" ||
    filters.plataforma !== "all" ||
    filters.produto !== "all" ||
    filters.periodo !== "today";

  return (
    <div className="card mb-6 p-4">
      <div className="flex flex-col gap-4">
        {/* Período de Visualização */}
        <div className="flex flex-wrap items-center justify-between gap-3">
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
                  aria-checked={filters.periodo === p.value}
                  onClick={() => update({ periodo: p.value })}
                  className={cn(
                    "h-7 rounded-md px-3 text-xs font-medium transition-colors",
                    filters.periodo === p.value
                      ? "bg-primary text-white shadow-sm"
                      : "text-muted hover:bg-elevated hover:text-fg",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {filters.periodo === "custom" && (
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Data inicial"
                  value={filters.from}
                  onChange={(e) => update({ periodo: "custom", from: e.target.value })}
                  className="input h-9 w-auto text-xs"
                />
                <span className="text-xs text-muted">até</span>
                <input
                  type="date"
                  aria-label="Data final"
                  value={filters.to}
                  onChange={(e) => update({ periodo: "custom", to: e.target.value })}
                  className="input h-9 w-auto text-xs"
                />
              </div>
            )}
          </div>

          {hasCustomFilters && (
            <button
              type="button"
              onClick={() => router.push("/resumo")}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs text-muted transition-colors hover:text-fg"
            >
              <X className="size-3.5" /> Limpar filtros
            </button>
          )}
        </div>

        {/* Selectors */}
        <div className="flex flex-wrap items-end gap-3 border-t border-line/70 pt-3">
          <span className="hidden h-9 items-center gap-1.5 text-xs font-medium text-muted lg:inline-flex">
            <Filter className="size-3.5" /> Filtros:
          </span>

          <FilterSelect
            id="filter-conta"
            label="Conta de Anúncio"
            value={filters.conta}
            onChange={(v) => update({ conta: v })}
            options={[
              { value: "all", label: "Qualquer conta" },
              ...options.accounts.map((a) => ({
                value: a.id,
                label: `${a.name} (${a.platform.toUpperCase()})`,
              })),
            ]}
          />

          <FilterSelect
            id="filter-fonte"
            label="Fonte de Tráfego"
            value={filters.fonte}
            onChange={(v) => update({ fonte: v })}
            options={[
              { value: "all", label: "Qualquer fonte" },
              ...(options.sources.length > 0
                ? options.sources.map((s) => ({ value: s, label: s }))
                : [
                    { value: "FB", label: "Meta (FB)" },
                    { value: "google", label: "Google" },
                    { value: "tiktok", label: "TikTok" },
                    { value: "kwai", label: "Kwai" },
                    { value: "taboola", label: "Taboola" },
                  ]),
            ]}
          />

          <FilterSelect
            id="filter-plataforma"
            label="Plataforma"
            value={filters.plataforma}
            onChange={(v) => update({ plataforma: v })}
            options={[
              { value: "all", label: "Qualquer plataforma" },
              ...options.platforms.map((p) => ({
                value: p,
                label: PLATFORM_LABELS[p] ?? p,
              })),
            ]}
          />

          <FilterSelect
            id="filter-produto"
            label="Produto"
            value={filters.produto}
            onChange={(v) => update({ produto: v })}
            options={[
              { value: "all", label: "Qualquer produto" },
              ...options.products.map((p) => ({ value: p, label: p })),
            ]}
          />
        </div>
      </div>
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Info, Plug, RefreshCw, X } from "lucide-react";
import { useDashboards, useNow } from "@/components/providers/dashboard-provider";
import type { ResumoData, ResumoFilters, ResumoPeriod } from "@/lib/data/resumo";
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

function relativeTime(from: number | null, now: number | null) {
  if (from === null || now === null) return "Atualizando…";
  const minutes = Math.max(0, Math.floor((now - from) / 60_000));
  if (minutes < 1) return "Atualizado agora mesmo";
  if (minutes === 1) return "Atualizado há 1 minuto";
  if (minutes < 60) return `Atualizado há ${minutes} minutos`;
  const hours = Math.floor(minutes / 60);
  return `Atualizado há ${hours} ${hours === 1 ? "hora" : "horas"}`;
}

function FilterSelect({
  id,
  className,
  label,
  tooltip,
  value,
  disabled,
  onChange,
  options,
}: {
  id: string;
  className?: string;
  label: string;
  tooltip?: string;
  value: string;
  disabled?: boolean;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="mb-1 flex items-center gap-1">
        <label htmlFor={id} className="truncate text-[11px] font-medium text-muted">
          {label}
        </label>
        {tooltip && (
          <span className="group/tip relative inline-flex shrink-0">
            <Info className="size-3 text-muted/80" />
            <span
              role="tooltip"
              className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-48 -translate-x-1/2 rounded-lg border border-line bg-elevated px-2.5 py-1.5 text-[11px] text-fg opacity-0 shadow-xl transition-opacity group-hover/tip:visible group-hover/tip:opacity-100"
            >
              {tooltip}
            </span>
          </span>
        )}
      </div>
      <div className="relative">
        <select
          id={id}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          className="input h-9 cursor-pointer appearance-none pr-8 text-xs disabled:opacity-60"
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
  options: ResumoData["filterOptions"];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { current, lastUpdated, refresh, refreshing, syncMessage } = useDashboards();
  const now = useNow();
  const [showMore, setShowMore] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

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

  const metaAccounts = useMemo(
    () => options.accounts.filter((a) => a.platform === "meta"),
    [options.accounts],
  );
  const otherAccounts = useMemo(
    () => options.accounts.filter((a) => a.platform !== "meta"),
    [options.accounts],
  );

  const hasExplicitBmParam = searchParams.has("bm");
  const activeSelectedAccount = useMemo(() => {
    if (filters.conta !== "all") {
      return options.accounts.find((a) => a.id === filters.conta) ?? null;
    }
    return options.accounts.find((a) => a.id === options.selectedAccountId) ?? null;
  }, [filters.conta, options.accounts, options.selectedAccountId]);

  const effectiveBm =
    filters.bm !== "all"
      ? filters.bm
      : hasExplicitBmParam
        ? "all"
        : activeSelectedAccount?.businessId ?? options.selectedBusinessId ?? "all";

  const effectiveConta =
    filters.conta !== "all"
      ? filters.conta
      : filters.bm !== "all"
        ? "all"
        : hasExplicitBmParam
          ? "all"
          : options.selectedAccountId ?? "all";

  const visibleAccounts = useMemo(() => {
    const filteredMeta =
      effectiveBm === "all"
        ? metaAccounts
        : metaAccounts.filter((a) => a.businessId === effectiveBm);
    return [...filteredMeta, ...otherAccounts];
  }, [effectiveBm, metaAccounts, otherAccounts]);

  async function persistMetaSelection(accountId: string) {
    setSwitchError(null);
    setSwitchingAccount(true);
    try {
      const res = await fetch("/api/meta/select-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dashboard_id: current?.id ?? null,
          account_id: accountId,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setSwitchError(json.error ?? "Não foi possível trocar a conta Meta.");
      }
    } catch {
      setSwitchError("Falha de rede ao trocar a conta Meta.");
    } finally {
      setSwitchingAccount(false);
    }
  }

  async function handleBmChange(nextBm: string) {
    setSwitchError(null);
    if (nextBm === "all") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("bm", "all");
      params.delete("conta");
      router.push(`/resumo?${params.toString()}`);
      return;
    }

    const bmAccounts = metaAccounts.filter((a) => a.businessId === nextBm);
    if (bmAccounts.length === 1) {
      const only = bmAccounts[0];
      await persistMetaSelection(only.id);
      update({ bm: nextBm, conta: only.id });
      await refresh();
      return;
    }

    update({ bm: nextBm, conta: "all" });
  }

  async function handleContaChange(nextConta: string) {
    setSwitchError(null);
    if (nextConta === "all") {
      update({
        bm: effectiveBm !== "all" ? effectiveBm : "all",
        conta: "all",
      });
      return;
    }

    const target = options.accounts.find((a) => a.id === nextConta);
    if (target && target.platform === "meta") {
      await persistMetaSelection(target.id);
      update({
        bm: target.businessId || effectiveBm || "all",
        conta: target.id,
      });
      await refresh();
      return;
    }

    update({ conta: nextConta });
  }

  const hasCustomFilters =
    filters.bm !== "all" ||
    filters.conta !== "all" ||
    filters.fonte !== "all" ||
    filters.plataforma !== "all" ||
    filters.produto !== "all" ||
    filters.periodo !== "today";

  const hiddenActiveFilters = [effectiveBm, filters.fonte, filters.plataforma, filters.produto].filter((value) => value !== "all").length;

  return (
    <div className="card mb-3 p-3 sm:mb-5 sm:p-5">
      {/* Cabeçalho do Resumo + Atualização */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-base font-semibold text-fg">Resumo</h1>

        <div className="flex items-center gap-2.5">
          <span className="hidden text-xs text-muted sm:inline" aria-live="polite">
            {relativeTime(lastUpdated, now)}
          </span>
          <Link
            href="/diagnostico"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs font-medium text-fg transition-colors hover:border-primary/40 hover:bg-surface lg:px-3.5"
          >
            Ver Diagnóstico
          </Link>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing || switchingAccount}
            className="hidden h-9 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white transition-colors hover:bg-primary-hover disabled:opacity-60 lg:inline-flex"
          >
            {(refreshing || switchingAccount) && (
              <RefreshCw className="size-3.5 animate-spin" />
            )}
            Atualizar
          </button>
        </div>
      </div>

      {/* Linha dos 6 seletores: Período, Portfólio (BM), Conta de Anúncio, Fonte, Plataforma, Produto */}
      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:gap-3 lg:mt-4 lg:grid-cols-3 xl:grid-cols-6">
        <FilterSelect
          id="filter-periodo"
          label="Período de Visualização"
          tooltip="Fuso horário: Brasília (GMT-3)"
          value={filters.periodo}
          onChange={(v) => update({ periodo: v })}
          options={PERIODS}
        />

        <FilterSelect
          id="filter-bm"
          className={showMore ? "" : "hidden lg:block"}
          label="Portfólio (BM)"
          tooltip="Escolha o Portfólio Empresarial para filtrar as contas de anúncios disponíveis"
          value={effectiveBm}
          disabled={switchingAccount}
          onChange={(v) => void handleBmChange(v)}
          options={[
            { value: "all", label: "Qualquer BM" },
            ...options.businesses.map((bm) => ({
              value: bm.id,
              label: `${bm.name} (${bm.accountCount})`,
            })),
          ]}
        />

        <FilterSelect
          id="filter-conta"
          label="Conta de Anúncio"
          value={effectiveConta}
          disabled={switchingAccount}
          onChange={(v) => void handleContaChange(v)}
          options={[
            {
              value: "all",
              label: effectiveBm !== "all" ? "Todas desta BM" : "Qualquer",
            },
            ...visibleAccounts.map((a) => ({
              value: a.id,
              label: a.accountId
                ? `${a.name} (${a.accountId})`
                : `${a.name} (${a.platform.toUpperCase()})`,
            })),
          ]}
        />

        <FilterSelect
          id="filter-fonte"
          className={showMore ? "" : "hidden lg:block"}
          label="Fonte de Tráfego"
          value={filters.fonte}
          onChange={(v) => update({ fonte: v })}
          options={[
            { value: "all", label: "Qualquer" },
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
          className={showMore ? "" : "hidden lg:block"}
          label="Plataforma"
          value={filters.plataforma}
          onChange={(v) => update({ plataforma: v })}
          options={[
            { value: "all", label: "Qualquer" },
            ...options.platforms.map((p) => ({
              value: p,
              label: PLATFORM_LABELS[p] ?? p,
            })),
          ]}
        />

        <FilterSelect
          id="filter-produto"
          className={showMore ? "" : "hidden lg:block"}
          label="Produto"
          value={filters.produto}
          onChange={(v) => update({ produto: v })}
          options={[
            { value: "all", label: "Qualquer" },
            ...options.products.map((p) => ({ value: p, label: p })),
          ]}
        />
      </div>

      {/* Datas customizadas */}
      {filters.periodo === "custom" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
          <span className="text-xs text-muted">Intervalo:</span>
          <input
            type="date"
            aria-label="Data inicial"
            value={filters.from}
            onChange={(e) => update({ periodo: "custom", from: e.target.value })}
            className="input h-8 w-auto text-xs"
          />
          <span className="text-xs text-muted">até</span>
          <input
            type="date"
            aria-label="Data final"
            value={filters.to}
            onChange={(e) => update({ periodo: "custom", to: e.target.value })}
            className="input h-8 w-auto text-xs"
          />
        </div>
      )}

      {/* Rodapé com "Mais filtros" */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-xs">
          {switchingAccount && (
            <span role="status" className="text-primary">
              Trocando conta…
            </span>
          )}
          {!switchingAccount && switchError && (
            <span role="alert" className="text-negative">
              {switchError}
            </span>
          )}
          {!switchingAccount && !switchError && syncMessage && (
            <span className="text-muted">{syncMessage}</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted transition-colors hover:text-fg"
        >
          <span>{showMore ? "Menos filtros" : "Mais filtros"}{hiddenActiveFilters > 0 && <span className="ml-1 text-primary lg:hidden">({hiddenActiveFilters} ativos)</span>}</span>
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform",
              showMore && "rotate-180",
            )}
          />
        </button>
      </div>

      {showMore && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3 text-xs">
          <span className="metric text-muted">
            Período ativo: <strong className="text-fg">{filters.from}</strong> até{" "}
            <strong className="text-fg">{filters.to}</strong>
          </span>

          <div className="flex items-center gap-2">
            {hasCustomFilters && (
              <button
                type="button"
                onClick={() => router.push("/resumo")}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs text-muted transition-colors hover:text-fg"
              >
                <X className="size-3.5" /> Limpar filtros
              </button>
            )}
            <Link
              href="/integracoes"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2.5 text-xs text-fg transition-colors hover:border-primary/50"
            >
              <Plug className="size-3.5 text-primary" /> Conectar fontes
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

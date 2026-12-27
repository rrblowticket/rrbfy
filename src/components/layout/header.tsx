"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Bell, Clock, Languages, Menu, RefreshCw, Trophy } from "lucide-react";
import { useDashboards, useNow } from "@/components/providers/dashboard-provider";
import { useUiPreferences } from "@/lib/ui-preferences";
import { LogoMark } from "@/components/brand/logo";
import { DashboardSwitcher } from "./dashboard-switcher";
import { HeaderControls } from "./header-controls";
import { ExportImportMenu } from "./export-import-menu";
import { Button } from "@/components/ui/button";
import { cn, formatCompactCurrency, formatCurrency } from "@/lib/utils";

/** Revenue milestone for the "Prêmios" progress bar. */
const PRIZE_GOAL = 1_000_000;

function relativeTime(from: number | null, now: number | null) {
  if (from === null || now === null) return "Atualizando…";
  const minutes = Math.max(0, Math.floor((now - from) / 60_000));
  if (minutes < 1) return "Atualizado agora mesmo";
  if (minutes === 1) return "Atualizado há 1 minuto";
  if (minutes < 60) return `Atualizado há ${minutes} minutos`;
  const hours = Math.floor(minutes / 60);
  return `Atualizado há ${hours} ${hours === 1 ? "hora" : "horas"}`;
}

function PrizeProgress({ value, valuesHidden }: { value: number; valuesHidden: boolean }) {
  const pct = Math.min(100, (value / PRIZE_GOAL) * 100);
  return (
    <div
      className="hidden min-w-[190px] flex-col gap-1.5 xl:flex"
      title="Progresso até a próxima premiação de faturamento"
    >
      <div className="flex items-center gap-1.5 text-xs">
        <Trophy className="size-3.5 text-chart-amber" />
        <span className="font-medium text-fg">Prêmios</span>
        <span className="text-line">|</span>
        <span className="metric text-muted">
          <span className="text-fg">
            {valuesHidden ? "R$ ••••" : formatCurrency(value)}
          </span>{" "}
          / {formatCompactCurrency(PRIZE_GOAL)}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Progresso de prêmios"
        aria-valuemin={0}
        aria-valuemax={PRIZE_GOAL}
        aria-valuenow={value}
        className="h-1.5 w-full overflow-hidden rounded-full bg-elevated"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-positive to-positive-bright transition-[width] duration-700"
          style={{ width: `${Math.max(pct, 0)}%` }}
        />
      </div>
    </div>
  );
}

export function Header({
  onOpenSidebar,
  userSlot,
}: {
  onOpenSidebar: () => void;
  userSlot: ReactNode;
}) {
  const { lastUpdated, refresh, refreshing } = useDashboards();
  const { valuesHidden } = useUiPreferences();
  const now = useNow();
  // Etapa 2: replace with the dashboard's accumulated approved revenue.
  const prizeValue = 0;

  return (
    <header className="fixed inset-x-0 top-0 z-30 h-16 border-b border-line bg-app/85 backdrop-blur-xl lg:left-64">
      <div className="flex h-full items-center gap-2 px-3 sm:gap-3 sm:px-6">
        <button
          type="button"
          id="sidebar-open"
          onClick={onOpenSidebar}
          aria-label="Abrir menu"
          aria-controls="app-sidebar"
          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg lg:hidden"
        >
          <Menu className="size-5" />
        </button>

        <Link
          href="/resumo"
          aria-label="RRBfy — Resumo"
          className="shrink-0 lg:hidden"
        >
          <LogoMark className="size-7" />
        </Link>

        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <DashboardSwitcher />
          <HeaderControls />
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
          <span
            className="hidden h-7 items-center gap-1.5 rounded-md border border-line px-2 text-[11px] font-semibold tracking-wide text-muted lg:inline-flex"
            title="Idioma"
          >
            <Languages className="size-3.5" />
            PT-BR
          </span>

          <PrizeProgress value={prizeValue} valuesHidden={valuesHidden} />

          <div className="hidden h-8 w-px bg-line xl:block" />

          <Link
            href="/notificacoes"
            aria-label="Notificações"
            title="Notificações"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-fg"
          >
            <Bell className="size-[18px]" />
          </Link>

          {userSlot}

          <span
            className="hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted 2xl:inline-flex"
            aria-live="polite"
          >
            <Clock className="size-3.5" />
            {relativeTime(lastUpdated, now)}
          </span>

          <ExportImportMenu />

          <Button
            id="refresh-data"
            onClick={refresh}
            disabled={refreshing}
            title={relativeTime(lastUpdated, now)}
            aria-label="Atualizar dados"
            className="px-2.5 sm:px-3.5"
          >
            <RefreshCw className={cn(refreshing && "animate-spin")} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
        </div>
      </div>
    </header>
  );
}

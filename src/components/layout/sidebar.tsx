"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Infinity as InfinityIcon, X } from "lucide-react";
import { NAV_SECTIONS } from "@/config/navigation";
import { Logo } from "@/components/brand/logo";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { useResumoEditor } from "@/lib/resumo-layout";
import { MetricsDrawer } from "@/components/resumo/metrics-drawer";
import { cn } from "@/lib/utils";

export function Sidebar({
  mobileOpen,
  onClose,
}: {
  mobileOpen: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const { current } = useDashboards();
  const dashboardId = current?.id ?? "default";
  const { isEditing } = useResumoEditor(dashboardId);
  const showMetricsDrawer = isEditing && pathname === "/resumo";

  return (
    <>
      {/* Mobile overlay */}
      <div
        aria-hidden
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-40 bg-black/60 backdrop-blur-sm transition-opacity lg:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />

      <aside
        id="app-sidebar"
        aria-label={showMetricsDrawer ? "Métricas disponíveis" : "Navegação principal"}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-surface transition-transform duration-200 ease-out lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        {showMetricsDrawer ? (
          <MetricsDrawer dashboardId={dashboardId} onClose={onClose} />
        ) : (
          <>
            <div className="flex h-16 shrink-0 items-center justify-between px-5">
              <Link href="/resumo" onClick={onClose} aria-label="rrbfy — Resumo">
                <Logo />
              </Link>
              <button
                type="button"
                id="sidebar-close"
                onClick={onClose}
                aria-label="Fechar menu"
                className="grid size-8 place-items-center rounded-md text-muted hover:bg-elevated hover:text-fg lg:hidden"
              >
                <X className="size-4" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto px-3 pb-4">
              {NAV_SECTIONS.map((section, i) => (
                <div key={section.title ?? i} className={cn(i > 0 && "mt-5")}>
                  {section.title && (
                    <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-[0.08em] text-muted/70 uppercase">
                      {section.title}
                    </p>
                  )}
                  <ul className="space-y-0.5">
                    {section.items.map(({ href, label, icon: Icon, badge }) => {
                      const active = pathname === href || pathname.startsWith(`${href}/`);
                      return (
                        <li key={href}>
                          <Link
                            href={href}
                            onClick={onClose}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "group relative flex h-9 items-center gap-3 rounded-lg px-3 text-sm transition-colors",
                              active
                                ? "bg-primary/12 font-medium text-fg"
                                : "text-muted hover:bg-elevated hover:text-fg",
                            )}
                          >
                            {active && (
                              <span
                                aria-hidden
                                className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-primary"
                              />
                            )}
                            <Icon
                              className={cn(
                                "size-4 shrink-0 transition-colors",
                                active ? "text-primary" : "text-muted group-hover:text-fg",
                              )}
                            />
                            <span className="truncate">{label}</span>
                            {badge && (
                              <span className="ml-auto rounded-md bg-positive/12 px-1.5 py-0.5 text-[10px] font-semibold text-positive-bright">
                                {badge}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>

            <div className="border-t border-line p-3">
              <div className="flex items-center gap-3 rounded-lg bg-elevated/60 px-3 py-2.5">
                <span className="grid size-7 place-items-center rounded-md bg-positive/12">
                  <InfinityIcon className="size-4 text-positive-bright" />
                </span>
                <div className="min-w-0 leading-tight">
                  <p className="text-xs font-medium text-fg">Plano Ilimitado</p>
                  <p className="truncate text-[11px] text-muted">Sem limite de dashboards</p>
                </div>
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}

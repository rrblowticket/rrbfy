"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Infinity as InfinityIcon,
  LayoutDashboard,
  MoreHorizontal,
  ShoppingCart,
  X,
} from "lucide-react";
import { NAV_SECTIONS } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { HeaderControls } from "./header-controls";
import { ExportImportMenu } from "./export-import-menu";

const PRIMARY_TABS = [
  { label: "Resumo", href: "/resumo", icon: LayoutDashboard },
  { label: "Meta", href: "/meta", icon: InfinityIcon },
  { label: "Pedidos", href: "/pedidos", icon: ShoppingCart },
  { label: "Eventos", href: "/eventos", icon: Activity },
] as const;

const PRIMARY_HREFS = new Set<string>(PRIMARY_TABS.map((t) => t.href));

export function MobileBottomNav({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  const isPrimaryActive = PRIMARY_TABS.some(
    (tab) => pathname === tab.href || pathname.startsWith(`${tab.href}/`),
  );
  const isMoreActive = !isPrimaryActive && pathname !== "/";

  useEffect(() => {
    if (!moreOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMoreOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [moreOpen]);

  return (
    <>
      {/* Bottom sheet: "Mais" */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mais opções"
        >
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
          />

          <div className="relative flex max-h-[82dvh] flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-fg">Mais recursos</h2>
                <p className="text-[11px] text-muted">
                  Acesse todas as áreas da plataforma RRBfy
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar mais opções"
                className="grid size-10 place-items-center rounded-xl text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-5" />
              </button>
            </div>

            <nav
              aria-label="Menu secundário mobile"
              className="flex-1 space-y-4 overflow-y-auto px-3 py-4"
              style={{ paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
            >
              <section className="space-y-2">
                <p className="px-2 text-[10px] font-semibold uppercase tracking-wide text-muted">Preferências do painel</p>
                <HeaderControls mobile onEditStart={() => { setMoreOpen(false); onOpenSidebar(); }} />
                <ExportImportMenu mobile />
                <button type="button" className="min-h-11 w-full rounded-lg border border-line px-3 text-left text-xs text-muted" onClick={() => { setMoreOpen(false); onOpenSidebar(); }}>Abrir painel lateral</button>
              </section>
              {NAV_SECTIONS.map((section, idx) => {
                const items = section.items.filter((item) => !PRIMARY_HREFS.has(item.href));
                if (items.length === 0) return null;
                return (
                  <div key={section.title ?? idx}>
                    {section.title && (
                      <p className="mb-1.5 px-2 text-[10px] font-semibold tracking-[0.08em] text-muted/75 uppercase">
                        {section.title}
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      {items.map(({ href, label, icon: Icon, badge }) => {
                        const active = pathname === href || pathname.startsWith(`${href}/`);
                        return (
                          <Link
                            key={href}
                            href={href}
                            onClick={() => setMoreOpen(false)}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors active:scale-[0.99]",
                              active
                                ? "border-primary/40 bg-primary/12 text-fg"
                                : "border-line/70 bg-elevated/40 text-muted hover:bg-elevated hover:text-fg",
                            )}
                          >
                            <Icon
                              className={cn(
                                "size-4 shrink-0",
                                active ? "text-primary" : "text-muted",
                              )}
                            />
                            <span className="truncate">{label}</span>
                            {badge && (
                              <span className="ml-auto rounded bg-positive/15 px-1.5 py-0.5 text-[10px] font-semibold text-positive-bright">
                                {badge}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Fixed bottom navigation bar */}
      <nav
        aria-label="Navegação inferior mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur-xl lg:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid h-16 grid-cols-5">
          {PRIMARY_TABS.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex min-h-11 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors active:bg-elevated/60",
                  active ? "text-primary" : "text-muted hover:text-fg",
                )}
              >
                {active && (
                  <span
                    aria-hidden
                    className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-primary"
                  />
                )}
                <Icon className="size-5 shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={cn(
              "relative flex min-h-11 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors active:bg-elevated/60",
              isMoreActive || moreOpen ? "text-primary" : "text-muted hover:text-fg",
            )}
          >
            {(isMoreActive || moreOpen) && (
              <span
                aria-hidden
                className="absolute inset-x-4 top-0 h-0.5 rounded-b-full bg-primary"
              />
            )}
            <MoreHorizontal className="size-5 shrink-0" />
            <span className="truncate">Mais</span>
          </button>
        </div>
      </nav>
    </>
  );
}

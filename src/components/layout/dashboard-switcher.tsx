"use client";

import { useState, type FormEvent } from "react";
import { Check, ChevronsUpDown, LayoutDashboard, Loader2, Plus } from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { useDismissable } from "@/hooks/use-dismissable";
import { cn } from "@/lib/utils";

export function DashboardSwitcher() {
  const { dashboards, current, loading, selectDashboard, createDashboard, source } =
    useDashboards();
  const { open, setOpen, ref } = useDismissable();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    await createDashboard(name);
    setSaving(false);
    setName("");
    setCreating(false);
    setOpen(false);
  }

  return (
    <div ref={ref} className="relative min-w-0 flex-1 lg:flex-initial">
      <button
        type="button"
        id="dashboard-switcher"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-full max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-line bg-elevated px-2 text-xs lg:h-9 lg:w-auto lg:gap-2 lg:px-3 lg:text-sm transition-colors hover:border-[#36414f]"
      >
        <LayoutDashboard className="hidden size-4 shrink-0 text-primary min-[390px]:block" />
        <span className="hidden text-muted lg:inline">Dashboard -</span>
        <span className="min-w-0 flex-1 truncate font-medium text-fg">
          {loading ? "Carregando…" : (current?.name ?? "Principal")}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted" />
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[4rem] z-50 lg:absolute lg:inset-x-auto lg:top-11 lg:left-0 lg:w-72 animate-pop-in overflow-hidden rounded-xl border border-line bg-surface shadow-2xl shadow-black/50">
          <div className="flex items-center justify-between px-3 pt-3 pb-2">
            <p className="text-[11px] font-semibold tracking-wide text-muted uppercase">
              Dashboards
            </p>
            <span className="metric text-[11px] text-muted">{dashboards.length}</span>
          </div>
          <ul role="listbox" aria-label="Dashboards" className="max-h-64 overflow-y-auto px-1.5">
            {dashboards.map((d) => {
              const selected = d.id === current?.id;
              return (
                <li key={d.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      selectDashboard(d.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                      selected ? "bg-primary/12 text-fg" : "text-muted hover:bg-elevated hover:text-fg",
                    )}
                  >
                    <span className="truncate">Dashboard - {d.name}</span>
                    {selected && <Check className="ml-auto size-4 shrink-0 text-primary" />}
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-1.5 border-t border-line p-1.5">
            {creating ? (
              <form onSubmit={onCreate} className="flex gap-1.5 p-1">
                <input
                  autoFocus
                  id="new-dashboard-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nome do dashboard"
                  className="input h-8 text-xs"
                  maxLength={60}
                />
                <button
                  type="submit"
                  disabled={saving || !name.trim()}
                  className="grid h-8 shrink-0 place-items-center rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50"
                >
                  {saving ? <Loader2 className="size-3.5 animate-spin" /> : "Criar"}
                </button>
              </form>
            ) : (
              <button
                type="button"
                id="create-dashboard"
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors hover:bg-elevated"
              >
                <Plus className="size-4 text-primary" />
                Criar novo dashboard
              </button>
            )}
            {source === "local" && (
              <p className="px-2.5 pt-1 pb-1.5 text-[11px] leading-snug text-muted">
                Salvo neste navegador. Aplique a migração do Supabase para sincronizar.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

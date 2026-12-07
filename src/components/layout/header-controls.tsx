"use client";

import { usePathname, useRouter } from "next/navigation";
import { Check, Eye, EyeOff, Palette, SquarePen } from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { useDismissable } from "@/hooks/use-dismissable";
import {
  useUiPreferences,
  type AccentColor,
  type ThemeMode,
} from "@/lib/ui-preferences";
import { useResumoEditor } from "@/lib/resumo-layout";
import { cn } from "@/lib/utils";

const THEME_OPTIONS: {
  id: ThemeMode;
  label: string;
  bg: string;
  surface: string;
  border: string;
}[] = [
  {
    id: "dark",
    label: "Escuro",
    bg: "#0B0F19",
    surface: "#111827",
    border: "#2A3441",
  },
  {
    id: "navy",
    label: "Utmify Navy",
    bg: "#0F172A",
    surface: "#1E293B",
    border: "#334155",
  },
  {
    id: "light",
    label: "Claro",
    bg: "#F1F5F9",
    surface: "#FFFFFF",
    border: "#CBD5E1",
  },
];

const ACCENT_OPTIONS: { id: AccentColor; label: string; hex: string }[] = [
  { id: "blue", label: "Azul", hex: "#2563EB" },
  { id: "emerald", label: "Esmeralda", hex: "#10B981" },
  { id: "violet", label: "Violeta", hex: "#7C3AED" },
  { id: "amber", label: "Âmbar", hex: "#F59E0B" },
  { id: "rose", label: "Rosa", hex: "#E11D48" },
  { id: "cyan", label: "Ciano", hex: "#06B6D4" },
];

export function HeaderControls() {
  const pathname = usePathname();
  const router = useRouter();
  const { current } = useDashboards();
  const dashboardId = current?.id ?? "default";
  const { valuesHidden, theme, accent, toggleValuesHidden, setTheme, setAccent } =
    useUiPreferences();
  const { isEditing, startEditing, cancelEditing } = useResumoEditor(dashboardId);
  const { open, setOpen, ref } = useDismissable();

  const editingResumo = isEditing && pathname === "/resumo";

  function handleEditToggle() {
    if (pathname !== "/resumo") {
      startEditing(dashboardId);
      router.push("/resumo");
      return;
    }
    if (isEditing) {
      cancelEditing();
    } else {
      startEditing(dashboardId);
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      {/* Ocultar / mostrar valores */}
      <button
        type="button"
        id="toggle-values-visibility"
        onClick={toggleValuesHidden}
        aria-label={valuesHidden ? "Mostrar valores" : "Ocultar valores"}
        aria-pressed={valuesHidden}
        title={valuesHidden ? "Mostrar valores" : "Ocultar valores"}
        className={cn(
          "grid size-8 place-items-center rounded-lg border transition-colors",
          valuesHidden
            ? "border-primary/40 bg-primary/15 text-primary"
            : "border-transparent text-muted hover:bg-elevated hover:text-fg",
        )}
      >
        {valuesHidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>

      {/* Paleta de cores / tema */}
      <div ref={ref} className="relative">
        <button
          type="button"
          id="theme-palette-trigger"
          onClick={() => setOpen((v) => !v)}
          aria-label="Aparência e paleta de cores"
          aria-expanded={open}
          title="Paleta de cores e tema"
          className={cn(
            "grid size-8 place-items-center rounded-lg border transition-colors",
            open
              ? "border-primary/40 bg-primary/15 text-primary"
              : "border-transparent text-muted hover:bg-elevated hover:text-fg",
          )}
        >
          <Palette className="size-4" />
        </button>

        {open && (
          <div className="absolute left-0 top-10 z-50 w-72 animate-pop-in rounded-xl border border-line bg-surface p-3.5 shadow-2xl shadow-black/50 sm:left-auto sm:right-0">
            <p className="text-xs font-semibold text-fg">Aparência e Cores</p>
            <p className="mt-0.5 text-[11px] text-muted">
              Escolha o tema do painel e a cor de destaque
            </p>

            <div className="mt-3">
              <p className="mb-1.5 text-[11px] font-medium text-muted">Tema</p>
              <div className="grid grid-cols-3 gap-1.5">
                {THEME_OPTIONS.map((opt) => {
                  const selected = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTheme(opt.id)}
                      className={cn(
                        "flex flex-col items-center gap-1.5 rounded-lg border p-2 text-[11px] font-medium transition-colors",
                        selected
                          ? "border-primary bg-primary/10 text-fg"
                          : "border-line bg-elevated/40 text-muted hover:text-fg",
                      )}
                    >
                      <span
                        className="flex h-5 w-9 items-center justify-center gap-1 rounded border"
                        style={{ backgroundColor: opt.bg, borderColor: opt.border }}
                      >
                        <span
                          className="h-3 w-3 rounded-sm"
                          style={{ backgroundColor: opt.surface }}
                        />
                        <span
                          className="h-3 w-3 rounded-full"
                          style={{
                            backgroundColor:
                              ACCENT_OPTIONS.find((a) => a.id === accent)?.hex ?? "#2563EB",
                          }}
                        />
                      </span>
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-3.5 border-t border-line pt-3">
              <p className="mb-2 text-[11px] font-medium text-muted">Cor de destaque</p>
              <div className="grid grid-cols-6 gap-2">
                {ACCENT_OPTIONS.map((opt) => {
                  const selected = accent === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAccent(opt.id)}
                      title={opt.label}
                      aria-label={`Cor ${opt.label}`}
                      className={cn(
                        "grid size-8 place-items-center rounded-full border-2 transition-transform hover:scale-105",
                        selected ? "border-fg scale-105" : "border-transparent",
                      )}
                      style={{ backgroundColor: opt.hex }}
                    >
                      {selected && <Check className="size-3.5 text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Lápis para editar layout do dashboard */}
      <button
        type="button"
        id="edit-dashboard-layout"
        onClick={handleEditToggle}
        aria-label={editingResumo ? "Sair da edição do dashboard" : "Editar layout do dashboard"}
        aria-pressed={editingResumo}
        title={editingResumo ? "Cancelar edição do dashboard" : "Editar layout do dashboard"}
        className={cn(
          "grid size-8 place-items-center rounded-lg border transition-colors",
          editingResumo
            ? "border-primary bg-primary text-white"
            : "border-transparent text-muted hover:bg-elevated hover:text-fg",
        )}
      >
        <SquarePen className="size-4" />
      </button>
    </div>
  );
}

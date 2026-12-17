"use client";

import { useEffect, useId, useRef, useState } from "react";
import { HelpCircle, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { MetricExplainability } from "@/lib/diagnostico/v2";

export function EntenderButton({
  explain,
  compact = false,
  onOpenLimits,
}: {
  explain: MetricExplainability;
  compact?: boolean;
  onOpenLimits?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        setOpen(false);
        requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  function handleClose() {
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={
          compact
            ? "inline-flex items-center gap-1 rounded border border-line/80 bg-elevated/60 px-1.5 py-0.5 text-[10px] font-medium text-muted transition-colors hover:border-primary/50 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/50"
            : "inline-flex items-center gap-1 rounded-md border border-line bg-elevated/70 px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-primary/50 hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/50"
        }
        aria-label={`Entender ${explain.label}`}
      >
        <HelpCircle className="size-3 text-primary" />
        <span>Entender</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          data-entender-open="true"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={handleClose}
        >
          <div
            className="card w-full max-w-md animate-pop-in overflow-hidden border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
              <div className="min-w-0">
                <h3 id={titleId} className="text-sm font-semibold text-fg">
                  {explain.label}
                </h3>
                <p className="metric mt-0.5 text-lg font-bold text-primary">
                  {explain.formattedValue}
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={handleClose}
                className="rounded-lg p-1 text-muted hover:bg-elevated hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/50"
                aria-label="Fechar explicação"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-3 p-4 text-xs leading-relaxed">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                  O que significa
                </p>
                <p className="mt-1 text-fg/95">{explain.simpleDefinition}</p>
              </div>

              <div className="rounded-lg border border-primary/25 bg-primary/8 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#93B4FB]">
                  Com seus números
                </p>
                <p className="mt-1 text-fg">{explain.filledFormula}</p>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-elevated/40 p-2.5">
                <div>
                  <span className="text-[11px] text-muted">Referência configurada: </span>
                  <span className="font-medium text-fg">{explain.referenceText}</span>
                </div>
                {onOpenLimits && explain.editableFieldLabel && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      handleClose();
                      onOpenLimits();
                    }}
                  >
                    <SlidersHorizontal className="size-3" /> Ajustar
                  </Button>
                )}
              </div>

              <div className="rounded-lg border border-chart-amber/25 bg-chart-amber/5 p-2.5 text-chart-amber">
                <strong>Cuidado / Limitação:</strong>{" "}
                <span className="text-fg/90">{explain.limitation}</span>
              </div>

              <div className="rounded-lg border border-positive/25 bg-positive/5 p-2.5 text-positive">
                <strong>Próxima ação:</strong>{" "}
                <span className="text-fg/90">{explain.suggestedAction}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

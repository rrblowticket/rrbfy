"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, RotateCcw, X } from "lucide-react";
import type { MetaLevel } from "@/lib/data/meta";
import {
  DEFAULT_VISIBLE_COLUMNS_BY_LEVEL,
  META_COLUMNS,
  META_COLUMNS_MAP,
  type MetaColumnId,
} from "../meta-columns-config";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const RRBFY_SOURCE_METRICS = new Set<MetaColumnId>([
  "sales",
  "individualSales",
  "revenue",
  "profit",
  "roas",
  "margin",
  "roi",
  "cpa",
  "productCosts",
]);

function getMetricSource(id: MetaColumnId): "RRBfy" | "Meta" {
  return RRBFY_SOURCE_METRICS.has(id) ? "RRBfy" : "Meta";
}

function getLevelLabel(level: MetaLevel): string {
  if (level === "campaigns") return "Campanhas";
  if (level === "adsets") return "Conjuntos";
  if (level === "ads") return "Anúncios";
  return "Contas";
}

export function MetaMetricsSheet({
  open,
  level,
  selectedColumns,
  saving,
  onClose,
  onSave,
}: {
  open: boolean;
  level: MetaLevel;
  selectedColumns: MetaColumnId[];
  saving?: boolean;
  onClose: () => void;
  onSave: (columns: MetaColumnId[]) => void;
}) {
  const [draft, setDraft] = useState<MetaColumnId[]>(selectedColumns);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const unselected = useMemo(
    () => META_COLUMNS.filter((c) => !draft.includes(c.id)),
    [draft],
  );

  if (!open) return null;

  const toggle = (id: MetaColumnId) => {
    setDraft((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const move = (index: number, delta: -1 | 1) => {
    setDraft((prev) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIndex, 0, moved);
      return copy;
    });
  };

  const restoreDefault = () => {
    setDraft([...DEFAULT_VISIBLE_COLUMNS_BY_LEVEL[level]]);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Configurar métricas"
    >
      <button
        type="button"
        aria-label="Fechar"
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
      />
      <div className="relative flex max-h-[88dvh] flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-fg">
              Configurar métricas — {getLevelLabel(level)}
            </h2>
            <p className="text-[11px] text-muted">
              Ative, desative e reordene os indicadores deste nível.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="grid size-10 place-items-center rounded-xl text-muted hover:bg-elevated hover:text-fg"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1 rounded bg-primary/15 px-2 py-0.5 font-medium text-primary">
              RRBfy
            </span>
            <span>Vendas/receita confirmadas via checkout</span>
            <span className="inline-flex items-center gap-1 rounded bg-elevated px-2 py-0.5 font-medium text-fg">
              Meta
            </span>
            <span>Entrega e mídia da API da Meta</span>
          </div>

          {/* Active & ordered */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wide text-fg uppercase">
                Ativas ({draft.length})
              </h3>
              <button
                type="button"
                onClick={restoreDefault}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted hover:bg-elevated hover:text-fg"
              >
                <RotateCcw className="size-3.5" />
                Restaurar padrão
              </button>
            </div>

            {draft.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-3 text-center text-xs text-muted">
                Selecione pelo menos uma métrica abaixo.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {draft.map((id, idx) => {
                  const def = META_COLUMNS_MAP.get(id);
                  if (!def) return null;
                  const source = getMetricSource(id);
                  return (
                    <li
                      key={id}
                      className="flex min-h-12 items-center gap-2 rounded-xl border border-primary/25 bg-elevated/60 px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => toggle(id)}
                        aria-label={`Ocultar ${def.pillLabel}`}
                        className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-white"
                      >
                        <Check className="size-4" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-fg">
                          {def.pillLabel}
                        </p>
                        <span
                          className={cn(
                            "inline-block rounded px-1.5 py-0.5 text-[10px] font-medium",
                            source === "RRBfy"
                              ? "bg-primary/15 text-primary"
                              : "bg-app/80 text-muted",
                          )}
                        >
                          Fonte: {source}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => move(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Mover ${def.pillLabel} para cima`}
                          className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg disabled:opacity-35"
                        >
                          <ArrowUp className="size-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => move(idx, 1)}
                          disabled={idx === draft.length - 1}
                          aria-label={`Mover ${def.pillLabel} para baixo`}
                          className="grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg disabled:opacity-35"
                        >
                          <ArrowDown className="size-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Available */}
          {unselected.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">
                Disponíveis ({unselected.length})
              </h3>
              <ul className="space-y-1.5">
                {unselected.map((def) => {
                  const source = getMetricSource(def.id);
                  return (
                    <li key={def.id}>
                      <button
                        type="button"
                        onClick={() => toggle(def.id)}
                        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-line bg-app/50 px-3 py-2 text-left transition-colors hover:bg-elevated"
                      >
                        <span className="truncate text-xs text-muted">{def.pillLabel}</span>
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium",
                            source === "RRBfy"
                              ? "bg-primary/15 text-primary"
                              : "bg-elevated text-muted",
                          )}
                        >
                          {source}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div
          className="flex shrink-0 items-center gap-2 border-t border-line bg-surface px-4 py-3"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            className="min-h-11 flex-1"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => onSave(draft)}
            disabled={draft.length === 0 || saving}
            className="min-h-11 flex-1"
          >
            {saving ? "Salvando…" : "Salvar configuração"}
          </Button>
        </div>
      </div>
    </div>
  );
}

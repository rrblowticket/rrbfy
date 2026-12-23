"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { classifyOperationalStatus } from "@/lib/meta/ad-status";
import type { CreativeDiagnosticRow } from "@/lib/diagnostico/v2";
import { cn, formatInteger } from "@/lib/utils";
import { EntenderButton } from "./diagnostico-entender-popover";

function fmtBrl2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

const SECTION_STATUS_TONE: Record<
  "ok" | "attention" | "critical" | "preliminary" | "na" | "missing",
  "positive" | "warning" | "negative" | "lilac" | "neutral"
> = {
  ok: "positive",
  attention: "warning",
  critical: "negative",
  preliminary: "lilac",
  na: "neutral",
  missing: "neutral",
};

export function DiagnosticoCreativeDrawer({
  creative,
  since,
  until,
  hasCpaTarget,
  onClose,
  onOpenLimits,
}: {
  creative: CreativeDiagnosticRow | null;
  since: string;
  until: string;
  hasCpaTarget: boolean;
  onClose: () => void;
  onOpenLimits: () => void;
}) {
  if (!creative) return null;
  return (
    <CreativeDrawerInner
      key={creative.compositeKey}
      creative={creative}
      since={since}
      until={until}
      hasCpaTarget={hasCpaTarget}
      onClose={onClose}
      onOpenLimits={onOpenLimits}
    />
  );
}

function CreativeDrawerInner({
  creative,
  since,
  until,
  hasCpaTarget,
  onClose,
  onOpenLimits,
}: {
  creative: CreativeDiagnosticRow;
  since: string;
  until: string;
  hasCpaTarget: boolean;
  onClose: () => void;
  onOpenLimits: () => void;
}) {
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [openSectionId, setOpenSectionId] = useState<string | null>(
    () =>
      creative.detailSections.find((s) => s.defaultExpanded)?.id ??
      creative.detailSections[0]?.id ??
      null,
  );

  useEffect(() => {
    requestAnimationFrame(() => closeBtnRef.current?.focus());
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        // Avoid double closing when an inner Entender dialog handles Escape
        if (document.querySelector('[data-entender-open="true"]')) return;
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full flex-col overflow-hidden border-l border-line bg-surface shadow-2xl md:max-w-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-start gap-3">
            {creative.thumbnailUrl ? (
              <img
                src={creative.thumbnailUrl}
                alt=""
                className="size-12 shrink-0 rounded-lg border border-line object-cover bg-elevated"
              />
            ) : (
              <div className="flex size-12 shrink-0 items-center justify-center rounded-lg border border-line bg-elevated">
                {creative.creativeFormat === "video" ? (
                  <Film className="size-5 text-primary" />
                ) : (
                  <ImageIcon className="size-5 text-chart-amber" />
                )}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 id={titleId} className="truncate text-sm font-bold text-fg sm:text-base">
                  {creative.adName}
                </h2>
                {(() => {
                  const op = classifyOperationalStatus(
                    creative.effectiveStatus,
                    creative.effectiveStatus,
                  );
                  return (
                    <Badge
                      tone={
                        op.isArchived ? "neutral" : op.isPaused ? "warning" : "positive"
                      }
                    >
                      {op.labelPtBr}
                    </Badge>
                  );
                })()}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {creative.campaignName} • Recorte {since} a {until}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] text-muted">
                <span>
                  Gasto: <strong className="metric text-fg">{fmtBrl2(creative.spend)}</strong>
                </span>
                <span>
                  Impressões:{" "}
                  <strong className="metric text-fg">{formatInteger(creative.impressions)}</strong>
                </span>
                <span>
                  Cliques link:{" "}
                  <strong className="metric text-fg">{formatInteger(creative.linkClicks)}</strong>
                </span>
              </div>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:bg-elevated hover:text-fg focus-visible:ring-2 focus-visible:ring-primary/50"
            aria-label="Fechar diagnóstico individual"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Round balance & budget level notice */}
          {(creative.roundProgress || creative.budgetCheckWarning) && (
            <div className="space-y-2 rounded-xl border border-line bg-elevated/40 p-3 text-xs">
              {creative.roundProgress && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-muted">Rodada {creative.roundProgress.roundName}: </span>
                    <strong className="metric text-fg">
                      {fmtBrl2(creative.roundProgress.cumulativeSpend)}
                    </strong>
                    {creative.roundProgress.adLimit !== null && (
                      <span className="text-muted">
                        {" "}
                        / limite {fmtBrl2(creative.roundProgress.adLimit)}
                      </span>
                    )}
                  </div>
                  {creative.roundProgress.adLimit !== null && (
                    <Badge
                      tone={creative.roundProgress.exceededAmount > 0 ? "negative" : "primary"}
                    >
                      {creative.roundProgress.exceededAmount > 0
                        ? `Excedido ${fmtBrl2(creative.roundProgress.exceededAmount)}`
                        : `Saldo ${fmtBrl2(creative.roundProgress.remainingBalance)}`}
                    </Badge>
                  )}
                </div>
              )}
              {creative.roundProgress?.isPartialHistory && (
                <p className="text-[11px] text-chart-amber">
                  Histórico parcial: o banco não possui dados anteriores à data de início completa da rodada.
                </p>
              )}
              {creative.budgetCheckWarning && (
                <p className="flex items-start gap-1.5 text-[11px] text-chart-amber">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  <span>{creative.budgetCheckWarning}</span>
                </p>
              )}
            </div>
          )}

          {/* Recommendation card ALWAYS before accordion details */}
          <div className="rounded-xl border border-primary/30 bg-primary/8 p-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone={creative.decision.situationTone}>{creative.decision.situation}</Badge>
              <span className="text-[11px] text-muted">
                Confiança:{" "}
                <strong className="text-fg capitalize">{creative.decision.confidence}</strong>
              </span>
            </div>
            <h3 className="mt-2 text-sm font-semibold text-fg">
              {creative.decision.headline}
            </h3>
            <p className="mt-1 leading-relaxed text-fg/90">{creative.decision.explanation}</p>

            {creative.decision.requiredConversionExplanation && (
              <p className="mt-2 rounded-lg border border-line/80 bg-surface/60 px-2.5 py-2 text-[11px] text-muted">
                {creative.decision.requiredConversionExplanation}
              </p>
            )}

            <div className="mt-3 space-y-1.5 border-t border-line/70 pt-2.5 text-[11px]">
              <p>
                <strong className="text-positive">Próxima ação:</strong>{" "}
                <span className="text-fg">{creative.decision.nextAction}</span>
              </p>
              <p>
                <strong className="text-fg">Onde mexer:</strong>{" "}
                <span className="text-muted">{creative.decision.whereToChange}</span>
              </p>
              <p>
                <strong className="text-fg">O que preservar:</strong>{" "}
                <span className="text-muted">{creative.decision.whatToPreserve}</span>
              </p>
              <p>
                <strong className="text-fg">Quando reavaliar:</strong>{" "}
                <span className="text-muted">{creative.decision.reevaluationCondition}</span>
              </p>
            </div>

            {!hasCpaTarget && (
              <div className="mt-3">
                <Button variant="secondary" size="sm" onClick={onOpenLimits}>
                  <SlidersHorizontal className="size-3.5" /> Definir meta de custo por compra
                </Button>
              </div>
            )}
          </div>

          {/* Five Expandable Accordion Rows — ONLY priority problem open initially */}
          <div className="space-y-2">
            {creative.detailSections.map((sec) => {
              const isOpen = openSectionId === sec.id;
              return (
                <div
                  key={sec.id}
                  className={cn(
                    "overflow-hidden rounded-xl border transition-colors",
                    sec.status === "critical"
                      ? "border-negative/35 bg-negative/5"
                      : "border-line bg-elevated/30",
                  )}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenSectionId(isOpen ? null : sec.id)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left hover:bg-elevated/60 focus-visible:ring-2 focus-visible:ring-primary/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-fg">{sec.title}</span>
                        <Badge tone={SECTION_STATUS_TONE[sec.status]}>{sec.statusLabel}</Badge>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-muted">{sec.summaryText}</p>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="size-4 shrink-0 text-muted" />
                    ) : (
                      <ChevronDown className="size-4 shrink-0 text-muted" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="divide-y divide-line/60 border-t border-line/70 bg-surface/60">
                      {sec.items.map((item) => (
                        <div
                          key={item.key}
                          className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="text-muted">{item.label}</p>
                            {item.note && (
                              <p className="mt-0.5 text-[10px] text-muted/85">{item.note}</p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="metric font-semibold text-fg">{item.value}</span>
                            <EntenderButton
                              explain={item.explain}
                              compact
                              onOpenLimits={onOpenLimits}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

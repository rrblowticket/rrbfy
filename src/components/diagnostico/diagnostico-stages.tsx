"use client";

import { useState } from "react";
import { Check, Code2, Copy, Info, X } from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { DiagnosticStageResult, StageStatus } from "@/lib/diagnostico/types";
import { cn } from "@/lib/utils";

const STATUS_META: Record<
  StageStatus,
  { label: string; tone: "positive" | "warning" | "negative" | "neutral" | "lilac" }
> = {
  healthy: { label: "Saudável", tone: "positive" },
  warning: { label: "Atenção", tone: "warning" },
  critical: { label: "Gargalo crítico", tone: "negative" },
  insufficient: { label: "Amostra baixa", tone: "lilac" },
  no_data: { label: "Sem dado", tone: "neutral" },
  na: { label: "N/A", tone: "neutral" },
};

export function DiagnosticoStagesGrid({
  stages,
  telemetryTokenId,
  telemetrySummary,
}: {
  stages: DiagnosticStageResult[];
  telemetryTokenId: string | null;
  telemetrySummary: {
    hasTelemetryData: boolean;
    totalSessions: number;
    stagesCount: Record<string, number>;
    planClicks: Record<string, number>;
  };
}) {
  const [selectedStage, setSelectedStage] = useState<DiagnosticStageResult | null>(null);
  const [snippetModalOpen, setSnippetModalOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://app.seu-dominio.com";
  const snippetCode = telemetryTokenId
    ? `<script defer src="${origin}/api/diagnostico/telemetry?pid=${telemetryTokenId}&ver=v1"></script>`
    : `<!-- Primeiro crie um Pixel em Integrações → Passo 5 para obter seu ?pid= -->\n<script defer src="${origin}/api/diagnostico/telemetry?pid=SEU_PIXEL_ID&ver=v1"></script>`;

  async function copySnippet() {
    await navigator.clipboard.writeText(snippetCode).catch(() => null);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <>
      <Card>
        <CardHeader
          title="Diagnóstico das 11 Etapas do Funil"
          description="Clique em qualquer etapa para ver evidências, causas e estado real (nunca confunde N/A, ausência de dado e zero real)"
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSnippetModalOpen(true)}
            >
              <Code2 />
              {telemetrySummary.hasTelemetryData
                ? `Telemetria ativa (${telemetrySummary.totalSessions} sessões)`
                : "Instalar telemetria opcional da página"}
            </Button>
          }
        />

        <div className="grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
          {stages.map((st) => {
            const meta = STATUS_META[st.status];
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setSelectedStage(st)}
                className={cn(
                  "flex flex-col justify-between rounded-xl border border-line bg-elevated/35 p-4 text-left transition-all hover:border-primary/45 hover:bg-elevated/60",
                  st.status === "critical" && "border-negative/35 bg-negative/5",
                )}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-fg">{st.name}</span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted">{st.headline}</p>
                </div>

                <div className="mt-4 flex items-end justify-between border-t border-line/70 pt-3">
                  <div>
                    <p className="text-[11px] text-muted">{st.primaryMetricLabel}</p>
                    <p className="metric mt-0.5 text-base font-bold text-fg">
                      {st.primaryMetricValue}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-primary">
                    <Info className="size-3" /> Detalhes
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </Card>

      {/* Modal Detalhes da Etapa */}
      {selectedStage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setSelectedStage(null)}
        >
          <div
            className="card w-full max-w-lg animate-pop-in overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <Badge tone={STATUS_META[selectedStage.status].tone}>
                  {STATUS_META[selectedStage.status].label}
                </Badge>
                <h3 className="mt-1.5 text-sm font-semibold text-fg">
                  {selectedStage.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStage(null)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3 text-xs leading-relaxed">
              <div className="rounded-lg border border-line bg-elevated/40 p-3">
                <p className="text-muted">{selectedStage.primaryMetricLabel}</p>
                <p className="metric mt-0.5 text-lg font-bold text-fg">
                  {selectedStage.primaryMetricValue}
                </p>
                <p className="mt-1 text-[11px] text-muted">{selectedStage.benchmarkText}</p>
              </div>

              <p className="text-fg">{selectedStage.explanation}</p>

              {selectedStage.evidence.length > 0 && (
                <div>
                  <p className="mb-1.5 font-semibold text-fg">Evidências medidas:</p>
                  <ul className="list-disc space-y-1 pl-4 text-muted">
                    {selectedStage.evidence.map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedStage.requiresTelemetry && !telemetrySummary.hasTelemetryData && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/10 p-3">
                  <span className="text-fg">
                    Ative o snippet opcional para medir rolagem até a oferta e cliques nos planos.
                  </span>
                  <Button
                    size="sm"
                    onClick={() => {
                      setSelectedStage(null);
                      setSnippetModalOpen(true);
                    }}
                  >
                    Copiar script
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal Telemetria Opcional Sem PII */}
      {snippetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setSnippetModalOpen(false)}
        >
          <div
            className="card w-full max-w-xl animate-pop-in overflow-hidden p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-semibold text-fg">
                  Telemetria Opcional da Página Externa (Etapas 5 e 6)
                </h3>
                <p className="mt-0.5 text-xs text-muted">
                  Script separado que NÃO altera o utm-script.js nem o pixel.js. Sem cookies e sem PII.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSnippetModalOpen(false)}
                className="grid size-7 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs leading-relaxed">
              <p className="text-muted">
                Cole antes de <code className="text-fg">&lt;/body&gt;</code> na sua página de vendas. Respeita automaticamente consentimento (<code className="text-fg">window.RRBFY_TELEMETRY_CONSENT = false</code> desativa) e <code className="text-fg">DoNotTrack</code>.
              </p>
              <pre className="overflow-x-auto rounded-lg border border-line bg-app p-3 font-mono text-[11px] text-positive-bright">
                {snippetCode}
              </pre>
              <p className="text-muted">
                Opcionalmente marque blocos HTML com{" "}
                <code className="text-fg">data-rrbfy-stage=&quot;offer_view&quot;</code>,{" "}
                <code className="text-fg">data-rrbfy-stage=&quot;plans_view&quot;</code> e botões com{" "}
                <code className="text-fg">data-rrbfy-plan=&quot;basico&quot;</code>.
              </p>

              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button variant="secondary" onClick={() => setSnippetModalOpen(false)}>
                  Fechar
                </Button>
                <Button onClick={copySnippet}>
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copiado!" : "Copiar snippet"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

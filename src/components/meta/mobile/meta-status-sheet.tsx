"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pause, Play, X } from "lucide-react";
import type { MetaLevel, MetaTableRow } from "@/lib/data/meta";
import type { MetaObjectLevel } from "@/lib/meta/management";
import { Button } from "@/components/ui/button";

function mapRowLevel(level: MetaLevel): MetaObjectLevel | null {
  if (level === "campaigns") return "campaign";
  if (level === "adsets") return "adset";
  if (level === "ads") return "ad";
  return null;
}

function levelLabelPt(level: MetaObjectLevel): string {
  if (level === "campaign") return "campanha";
  if (level === "adset") return "conjunto";
  return "anúncio";
}

const blockedSimulationRequest: typeof fetch = async () => { throw new Error("Transporte simulado ausente"); };

export function MetaStatusSheet({
  target,
  level,
  dashboardId,
  managementRequest,
  simulated = false,
  onClose,
  onConfirmed,
}: {
  target: { row: MetaTableRow; nextStatus: "ACTIVE" | "PAUSED" } | null;
  level: MetaLevel;
  dashboardId: string;
  managementRequest?: typeof fetch;
  simulated?: boolean;
  onClose: () => void;
  onConfirmed: (rowId: string, nextStatus: "active" | "paused") => void;
}) {
  const request = managementRequest ?? (simulated ? blockedSimulationRequest : fetch);
  const [saving, setSaving] = useState(false);
  const [mustRefresh, setMustRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [auditWarning, setAuditWarning] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!target) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [target, saving, onClose]);

  if (!target) return null;

  const objectType = mapRowLevel(level);
  if (!objectType) return null;

  const isPausing = target.nextStatus === "PAUSED";
  const noun = levelLabelPt(objectType);

  const handleConfirm = async () => {
    if (saving || mustRefresh) return;
    setSaving(true);
    setError(null);
    setAuditWarning(null);
    try {
      const res = await request("/api/meta/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_status",
          confirm: true,
          dashboardId,
          objectType,
          objectId: target.row.externalId || target.row.id,
          accountRecordId: target.row.accountId,
          ...(target.row.externalAccountId ? { accountId: target.row.externalAccountId } : {}),
          status: target.nextStatus,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            outcome?: string;
            confirmedFromMeta?: boolean;
            requireRefresh?: boolean;
            configuredStatus?: string;
            effectiveStatus?: string;
            error?: string;
            auditWarning?: string | null;
          }
        | null;

      if (json?.auditWarning) {
        setAuditWarning(json.auditWarning);
      }

      if (
        json?.outcome === "indeterminate" ||
        json?.confirmedFromMeta === false ||
        json?.requireRefresh === true
      ) {
        setMustRefresh(true);
        setError(
          json.error ||
            "Não foi possível confirmar o novo status na Meta. Faça uma nova consulta antes de tentar novamente.",
        );
        return;
      }

      if (!res.ok || !json?.ok) {
        setError(json?.error || "A Meta recusou a alteração de status.");
        return;
      }
      setDone(true);
      onConfirmed(
        target.row.id,
        (json.configuredStatus ?? target.nextStatus) === "ACTIVE" ? "active" : "paused",
      );
    } catch {
      setMustRefresh(true);
      setError(
        "Falha de conexão durante o envio à Meta. Não é possível saber se o status foi alterado — faça uma nova consulta antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end md:items-center md:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={isPausing ? "Pausar item" : "Reativar item"}
    >
      <button
        type="button"
        aria-label="Fechar"
        onClick={() => {
          if (!saving) onClose();
        }}
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
      />
      <div className="relative flex w-full flex-col rounded-t-2xl border border-line bg-surface shadow-2xl md:max-w-md md:rounded-2xl">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-fg">
            {isPausing ? `Pausar ${noun}` : `Reativar ${noun}`}
          </h2>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar"
            className="grid size-10 place-items-center rounded-xl text-muted hover:bg-elevated hover:text-fg disabled:opacity-40"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-3 px-4 py-4 text-xs">
          {simulated && <p className="text-chart-amber">SIMULAÇÃO · nenhum envio à Meta</p>}
          <div className="rounded-xl border border-line bg-app/60 p-3">
            <p className="font-semibold text-fg">{target.row.name}</p>
            <p className="mt-1 text-[11px] text-muted">
              Conta: {target.row.accountName || target.row.accountId}
            </p>
            <p className="mt-0.5 text-[11px] text-muted">
              Status efetivo atual: {target.row.statusLabelPtBr || target.row.status}
            </p>
          </div>

          {objectType === "campaign" && isPausing && (
            <p className="rounded-xl border border-chart-amber/35 bg-chart-amber/10 p-3 text-chart-amber">
              Pausar esta campanha interrompe a entrega de todos os conjuntos e anúncios vinculados a ela.
            </p>
          )}
          {objectType !== "campaign" && !isPausing && (
            <p className="rounded-xl border border-line bg-elevated/50 p-3 text-muted">
              Se um nível superior (campanha ou conjunto) estiver pausado, este item continuará sem entrega até o nível superior ser reativado.
            </p>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-negative/40 bg-negative/10 p-3 text-negative">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {done && (
            <div className="flex items-start gap-2 rounded-xl border border-positive/40 bg-positive/10 p-3 text-positive-bright">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>
                {simulated ? "Status simulado confirmado para" : "Status atualizado e confirmado pela Meta para"}{" "}
                {isPausing ? "PAUSADO" : "ATIVO"}.
              </span>
            </div>
          )}

          {auditWarning && (
            <div className="flex items-start gap-2 rounded-xl border border-chart-amber/40 bg-chart-amber/10 p-3 text-chart-amber">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>Aviso de auditoria: {auditWarning}</span>
            </div>
          )}
        </div>

        <div
          className="flex items-center gap-2 border-t border-line px-4 py-3"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={onClose}
            className="min-h-11 flex-1"
          >
            {done || mustRefresh ? "Fechar" : "Cancelar"}
          </Button>
          {!done && !mustRefresh && (
            <Button
              type="button"
              onClick={handleConfirm}
              disabled={saving}
              className="min-h-11 flex-1"
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Enviando…
                </>
              ) : isPausing ? (
                <>
                  <Pause className="size-4" />
                  Confirmar pausa
                </>
              ) : (
                <>
                  <Play className="size-4" />
                  Confirmar reativação
                </>
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

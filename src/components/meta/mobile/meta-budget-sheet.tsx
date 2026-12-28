"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Minus, Plus, X } from "lucide-react";
import type { MetaLevel, MetaTableRow } from "@/lib/data/meta";
import {
  computeBudgetDiff,
  formatMoneyForCurrency,
  type MetaBudgetInspection,
  type MetaObjectLevel,
} from "@/lib/meta/management";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function mapRowLevel(level: MetaLevel): MetaObjectLevel | null {
  if (level === "campaigns") return "campaign";
  if (level === "adsets") return "adset";
  if (level === "ads") return "ad";
  return null;
}

const blockedSimulationRequest: typeof fetch = async () => { throw new Error("Transporte simulado ausente"); };

export function MetaBudgetSheet({
  row,
  level,
  dashboardId,
  managementRequest,
  simulated = false,
  onClose,
  onConfirmed,
}: {
  row: MetaTableRow | null;
  level: MetaLevel;
  dashboardId: string;
  managementRequest?: typeof fetch;
  simulated?: boolean;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const request = managementRequest ?? (simulated ? blockedSimulationRequest : fetch);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [mustRefresh, setMustRefresh] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successText, setSuccessText] = useState<string | null>(null);
  const [inspection, setInspection] = useState<MetaBudgetInspection | null>(null);
  const [inputValue, setInputValue] = useState("");

  useEffect(() => {
    if (!row) return;
    const objectType = mapRowLevel(level);
    if (!objectType) return;

    let cancelled = false;

    const qs = new URLSearchParams({
      action: "inspect",
      dashboardId,
      objectType,
      objectId: row.externalId || row.id,
      accountRecordId: row.accountId,
    });
    if (row.externalAccountId) {
      qs.set("accountId", row.externalAccountId);
    }

    request(`/api/meta/manage?${qs.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | { ok?: boolean; inspection?: MetaBudgetInspection; error?: string }
          | null;
        if (cancelled) return;
        if (!res.ok || !json?.ok || !json.inspection) {
          setError(json?.error || "Não foi possível consultar o orçamento atual na Meta.");
          return;
        }
        setInspection(json.inspection);
        if (json.inspection.currentBudgetMajor !== null) {
          setInputValue(json.inspection.currentBudgetMajor.toFixed(2).replace(".", ","));
        }
      })
      .catch(() => {
        if (!cancelled) setError("Falha de conexão ao consultar a API da Meta.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [row, level, dashboardId, request]);

  useEffect(() => {
    if (!row) return;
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
  }, [row, saving, onClose]);

  const parsedNext = useMemo(() => {
    const normalized = inputValue.replace(/\./g, "").replace(",", ".").trim();
    const n = Number(normalized);
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }, [inputValue]);

  const diff = useMemo(() => {
    if (!inspection?.currentBudgetMajor || parsedNext === null) return null;
    return computeBudgetDiff(inspection.currentBudgetMajor, parsedNext);
  }, [inspection, parsedNext]);

  if (!row) return null;

  const stepValue = (delta: number) => {
    const base = parsedNext ?? inspection?.currentBudgetMajor ?? 0;
    const next = Math.max(1, Math.round((base + delta) * 100) / 100);
    setInputValue(next.toFixed(2).replace(".", ","));
  };

  const handleConfirm = async () => {
    if (!inspection || !inspection.editable || saving || parsedNext === null || parsedNext <= 0) {
      return;
    }
    setSaving(true);
    setError(null);
    setSuccessText(null);
    try {
      const res = await request("/api/meta/manage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_budget",
          confirm: true,
          dashboardId,
          objectType: inspection.objectType,
          objectId: inspection.objectId,
          accountRecordId: row.accountId,
          accountId: row.externalAccountId || inspection.accountId,
          expectedStrategy: inspection.strategy,
          expectedPeriod: inspection.budgetPeriod,
          expectedCurrency: inspection.currency,
          expectedPreviousBudgetMajor: inspection.currentBudgetMajor,
          newBudgetMajor: parsedNext,
        }),
      });
      const json = (await res.json().catch(() => null)) as
        | {
            ok?: boolean;
            outcome?: string;
            code?: string;
            confirmedFromMeta?: boolean;
            requireRefresh?: boolean;
            inspection?: MetaBudgetInspection;
            error?: string;
            auditWarning?: string | null;
          }
        | null;

      if (json?.code === "state_changed" && json.inspection) {
        setInspection(json.inspection);
        if (json.inspection.currentBudgetMajor !== null) {
          setInputValue(json.inspection.currentBudgetMajor.toFixed(2).replace(".", ","));
        }
        setError(json.error || "O orçamento mudou na Meta. Revise os valores e confirme novamente.");
        return;
      }

      if (
        json?.outcome === "indeterminate" ||
        json?.confirmedFromMeta === false ||
        json?.requireRefresh === true
      ) {
        setMustRefresh(true);
        setError(
          json.error ||
            "Não foi possível confirmar o novo valor na Meta. Faça uma nova consulta antes de tentar novamente.",
        );
        return;
      }

      if (!res.ok || !json?.ok || !json.inspection) {
        setError(json?.error || "A Meta recusou a alteração de orçamento.");
        return;
      }

      setInspection(json.inspection);
      const confirmedMajor = json.inspection.currentBudgetMajor;
      const auditSuffix = json.auditWarning ? ` (Aviso de auditoria: ${json.auditWarning})` : "";
      setSuccessText(
        `${simulated ? "Orçamento simulado confirmado" : "Orçamento confirmado pela Meta"}: ${formatMoneyForCurrency(confirmedMajor, json.inspection.currency)}${auditSuffix}`,
      );
      onConfirmed();
    } catch {
      setMustRefresh(true);
      setError(
        "Falha de conexão durante o envio à Meta. Não é possível saber se o orçamento foi alterado — faça uma nova consulta antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  };

  const currency = inspection?.currency || "BRL";
  const periodLabel =
    inspection?.budgetPeriod === "daily"
      ? "Orçamento diário"
      : inspection?.budgetPeriod === "lifetime"
        ? "Orçamento vitalício"
        : "Orçamento";

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col justify-end md:items-center md:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="Alterar orçamento"
    >
      <button
        type="button"
        aria-label="Fechar"
        onClick={() => {
          if (!saving) onClose();
        }}
        className="absolute inset-0 bg-black/70 backdrop-blur-xs"
      />
      <div className="relative flex max-h-[90dvh] w-full flex-col rounded-t-2xl border border-line bg-surface shadow-2xl md:max-w-md md:rounded-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-fg">Alterar orçamento</h2>
            <p className="truncate text-[11px] text-muted">{row.name}</p>
            {simulated && <p className="text-[11px] text-chart-amber">SIMULAÇÃO · nenhum envio à Meta</p>}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Fechar"
            className="grid size-10 shrink-0 place-items-center rounded-xl text-muted hover:bg-elevated hover:text-fg disabled:opacity-40"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted">
              <Loader2 className="size-4 animate-spin text-primary" />
              {simulated ? "Consultando orçamento fictício…" : "Consultando orçamento oficial na Meta…"}
            </div>
          )}

          {!loading && error && (
            <div className="flex items-start gap-2 rounded-xl border border-negative/40 bg-negative/10 p-3 text-xs text-negative">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!loading && successText && (
            <div className="flex items-start gap-2 rounded-xl border border-positive/40 bg-positive/10 p-3 text-xs text-positive-bright">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
              <span>{successText}</span>
            </div>
          )}

          {!loading && inspection && (
            <>
              <div className="space-y-1.5 rounded-xl border border-line bg-app/60 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Conta de anúncios</span>
                  <span className="truncate font-medium text-fg">
                    {row.accountName || inspection.accountId}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Estratégia</span>
                  <span className="rounded bg-elevated px-2 py-0.5 text-[11px] font-semibold text-fg">
                    {inspection.strategy === "CBO"
                      ? "Campanha (CBO)"
                      : inspection.strategy === "ABO"
                        ? "Conjunto (ABO)"
                        : "Indefinida"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Tipo</span>
                  <span className="font-medium text-fg">{periodLabel}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted">Orçamento atual</span>
                  <span className="metric font-semibold text-fg">
                    {formatMoneyForCurrency(inspection.currentBudgetMajor, currency)}
                  </span>
                </div>
              </div>

              {!inspection.editable ? (
                <div className="rounded-xl border border-chart-amber/35 bg-chart-amber/10 p-3 text-xs text-chart-amber">
                  <p className="font-semibold">Edição indisponível neste nível</p>
                  <p className="mt-1 text-fg/85">
                    {inspection.reason ||
                      "Não foi possível confirmar com segurança o nível do orçamento na Meta."}
                  </p>
                  {inspection.parentCampaignName && inspection.parentBudgetMajor !== undefined && (
                    <p className="mt-2 text-[11px] text-muted">
                      Campanha responsável: {inspection.parentCampaignName} (
                      {formatMoneyForCurrency(inspection.parentBudgetMajor, currency)})
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-medium text-muted">
                      Novo valor ({currency})
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => stepValue(-10)}
                        disabled={saving}
                        aria-label="Diminuir 10"
                        className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-elevated text-fg active:scale-95 disabled:opacity-40"
                      >
                        <Minus className="size-4" />
                      </button>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={inputValue}
                        disabled={saving}
                        onChange={(e) => setInputValue(e.target.value)}
                        className="metric h-11 min-w-0 flex-1 rounded-xl border border-line bg-app px-3 text-center text-base font-semibold text-fg outline-none focus:border-primary"
                      />
                      <button
                        type="button"
                        onClick={() => stepValue(10)}
                        disabled={saving}
                        aria-label="Aumentar 10"
                        className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-elevated text-fg active:scale-95 disabled:opacity-40"
                      >
                        <Plus className="size-4" />
                      </button>
                    </div>
                  </label>

                  {diff && (
                    <div className="flex items-center justify-between rounded-xl border border-line bg-elevated/40 px-3 py-2 text-xs">
                      <span className="text-muted">Diferença</span>
                      <span
                        className={cn(
                          "metric font-semibold",
                          diff.absDiff > 0
                            ? "text-positive-bright"
                            : diff.absDiff < 0
                              ? "text-chart-amber"
                              : "text-muted",
                        )}
                      >
                        {diff.absDiff > 0 ? "+" : ""}
                        {formatMoneyForCurrency(diff.absDiff, currency)}
                        {diff.pctDiff !== null && (
                          <span className="ml-1.5 opacity-85">
                            ({diff.pctDiff > 0 ? "+" : ""}
                            {diff.pctDiff.toFixed(1).replace(".", ",")}%)
                          </span>
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div
          className="flex shrink-0 items-center gap-2 border-t border-line bg-surface px-4 py-3"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        >
          <Button
            type="button"
            variant="ghost"
            disabled={saving}
            onClick={onClose}
            className="min-h-11 flex-1"
          >
            {successText || mustRefresh ? "Fechar" : "Cancelar"}
          </Button>
          {inspection?.editable && !successText && !mustRefresh && (
            <Button
              type="button"
              onClick={handleConfirm}
              disabled={
                saving ||
                loading ||
                parsedNext === null ||
                parsedNext <= 0 ||
                (diff !== null && diff.absDiff === 0)
              }
              className="min-h-11 flex-1"
            >
              {saving ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Confirmando…
                </>
              ) : (
                "Confirmar alteração"
              )}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

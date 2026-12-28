"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Calculator,
  FlaskConical,
  Plus,
  Save,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DiagnosticoOfferBaseline } from "./diagnostico-offer-baseline";
import { campaignIdFromProfile, validLowTicket } from "@/lib/diagnostico/low-ticket";
import { computeProductEconomics } from "@/lib/diagnostico/profiles";
import type {
  DiagnosticTestRound,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";
import type { DiagnosticV2Report } from "@/lib/diagnostico/v2";
import { cn, formatCurrency } from "@/lib/utils";

type ModalTab = "meta" | "rodadas";

export function DiagnosticoRoundsModal({
  open,
  initialTab = "meta",
  dashboardId,
  dashboardName,
  profile: initialProfile,
  observed,
  testRounds,
  allCandidateAds,
  migration009Applied,
  onClose,
  onSelectRound,
}: {
  open: boolean;
  initialTab?: ModalTab;
  dashboardId: string | null;
  dashboardName: string;
  profile: ProductFinancialProfileInput;
  observed: { count: number; gross: number | null; net: number | null };
  testRounds: DiagnosticTestRound[];
  allCandidateAds: DiagnosticV2Report["allCandidateAds"];
  migration009Applied: boolean;
  onClose: () => void;
  onSelectRound: (roundId: string) => void;
}) {
  if (!open) return null;
  return (
    <RoundsModalInner
      key={`${initialTab}-${initialProfile.productKey}-${dashboardId ?? "default"}`}
      initialTab={initialTab}
      dashboardId={dashboardId}
      dashboardName={dashboardName}
      initialProfile={initialProfile}
      observed={observed}
      testRounds={testRounds}
      allCandidateAds={allCandidateAds}
      migration009Applied={migration009Applied}
      onClose={onClose}
      onSelectRound={onSelectRound}
    />
  );
}

function RoundsModalInner({
  initialTab,
  dashboardId,
  dashboardName,
  initialProfile,
  observed,
  testRounds,
  allCandidateAds,
  migration009Applied,
  onClose,
  onSelectRound,
}: {
  initialTab: ModalTab;
  dashboardId: string | null;
  dashboardName: string;
  initialProfile: ProductFinancialProfileInput;
  observed: { count: number; gross: number | null; net: number | null };
  testRounds: DiagnosticTestRound[];
  allCandidateAds: DiagnosticV2Report["allCandidateAds"];
  migration009Applied: boolean;
  onClose: () => void;
  onSelectRound: (roundId: string) => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [tab, setTab] = useState<ModalTab>(initialTab);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profile, setProfile] = useState<ProductFinancialProfileInput>(initialProfile);
  const [showRefs, setShowRefs] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  // Round editor state
  const [editingRoundId, setEditingRoundId] = useState<string | null>(null);
  const [roundName, setRoundName] = useState("");
  const [startedAt, setStartedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [endedAt, setEndedAt] = useState("");
  const [roundStatus, setRoundStatus] = useState<DiagnosticTestRound["status"]>("running");
  const [roundCpaTarget, setRoundCpaTarget] = useState("");
  const [dailyPerAd, setDailyPerAd] = useState("");
  const [plannedDays, setPlannedDays] = useState("");
  const [adSpendLimit, setAdSpendLimit] = useState("");
  const [totalSpendLimit, setTotalSpendLimit] = useState("");
  const [selectedAdKeys, setSelectedAdKeys] = useState<string[]>([]);
  const [roundHypothesis, setRoundHypothesis] = useState("");
  const [savingRound, setSavingRound] = useState(false);
  const [roundMsg, setRoundMsg] = useState<string | null>(null);

  useEffect(() => {
    requestAnimationFrame(() => closeRef.current?.focus());

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const previewEcon = useMemo(
    () => computeProductEconomics(profile, 0, 0, observed.count, observed.gross, observed.net),
    [profile, observed],
  );

  function loadRoundIntoForm(r: DiagnosticTestRound) {
    setEditingRoundId(r.id);
    setRoundName(r.name);
    setStartedAt(r.startedAt);
    setEndedAt(r.endedAt ?? "");
    setRoundStatus(r.status);
    setRoundCpaTarget(r.cpaTarget !== null ? String(r.cpaTarget) : "");
    setDailyPerAd(
      r.plannedDailyBudgetPerAd !== null ? String(r.plannedDailyBudgetPerAd) : "",
    );
    setPlannedDays(r.plannedDays !== null ? String(r.plannedDays) : "");
    setAdSpendLimit(r.adSpendLimit !== null ? String(r.adSpendLimit) : "");
    setTotalSpendLimit(r.totalSpendLimit !== null ? String(r.totalSpendLimit) : "");
    setSelectedAdKeys(r.participantAdKeys);
    setRoundHypothesis(r.hypothesis ?? "");
    setRoundMsg(null);
  }

  function resetRoundForm() {
    setEditingRoundId(null);
    setRoundName("");
    setStartedAt(new Date().toISOString().slice(0, 10));
    setEndedAt("");
    setRoundStatus("running");
    setRoundCpaTarget(
      profile.cpaTarget !== null
        ? String(profile.cpaTarget)
        : previewEcon.cpaTarget !== null
          ? String(previewEcon.cpaTarget)
          : "",
    );
    setDailyPerAd("");
    setPlannedDays("");
    setAdSpendLimit("");
    setTotalSpendLimit("");
    setSelectedAdKeys([]);
    setRoundHypothesis("");
    setRoundMsg(null);
  }

  function applyBudgetCalculation() {
    const d = Number(dailyPerAd);
    const days = Number(plannedDays);
    if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(days) || days <= 0) return;
    const perAd = Math.round(d * days * 100) / 100;
    const count = Math.max(1, selectedAdKeys.length);
    const tot = Math.round(perAd * count * 100) / 100;
    setAdSpendLimit(String(perAd));
    setTotalSpendLimit(String(tot));
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (profile.benchmarks.lowTicket && !validLowTicket(profile.benchmarks.lowTicket)) {
      setProfileSaved(false);
      setProfileMsg("Revise os valores, as faixas de classificação e a ordem dos limites antes de salvar.");
      return;
    }
    setSavingProfile(true);
    setProfileSaved(false);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/diagnostico/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_profile",
          dashboardId,
          profile: {
            ...profile,
            dashboardId,
          },
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        migrationPending?: boolean;
      };
      if (!res.ok || json.ok === false) {
        setProfileMsg(json.error ?? "Erro ao salvar configurações.");
      } else {
        setProfileSaved(!json.migrationPending);
        setProfileMsg(
          json.migrationPending
            ? "Não persistido: a migration 008 precisa estar aplicada no ambiente de homologação."
            : "Meta e referências salvas com sucesso.",
        );
        router.refresh();
      }
    } catch {
      setProfileMsg("Falha de rede ao salvar metas.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveRound(e: React.FormEvent) {
    e.preventDefault();
    setSavingRound(true);
    setRoundMsg(null);
    try {
      const res = await fetch("/api/diagnostico/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_test_round",
          id: editingRoundId,
          dashboardId,
          productKey: profile.productKey,
          productName: dashboardName,
          name: roundName.trim(),
          startedAt,
          endedAt: endedAt.trim() || null,
          status: roundStatus,
          cpaTarget: roundCpaTarget ? Number(roundCpaTarget) : null,
          adSpendLimit: adSpendLimit ? Number(adSpendLimit) : null,
          totalSpendLimit: totalSpendLimit ? Number(totalSpendLimit) : null,
          plannedDailyBudgetPerAd: dailyPerAd ? Number(dailyPerAd) : null,
          plannedDays: plannedDays ? Number(plannedDays) : null,
          participantAdKeys: selectedAdKeys,
          hypothesis: roundHypothesis.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        round?: { id?: string };
      };
      if (!res.ok || !json.ok) {
        setRoundMsg(json.error ?? "Não foi possível salvar a rodada.");
      } else {
        setRoundMsg("Rodada de teste salva.");
        if (json.round?.id) onSelectRound(String(json.round.id));
        resetRoundForm();
        router.refresh();
      }
    } catch {
      setRoundMsg("Falha de rede ao salvar a rodada.");
    } finally {
      setSavingRound(false);
    }
  }

  async function removeRound(id: string) {
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_test_round", id }),
    }).catch(() => null);
    if (editingRoundId === id) resetRoundForm();
    router.refresh();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            <h2 id={titleId} className="text-sm font-bold text-fg">
              Testes e limites — {dashboardName}
            </h2>
            <p className="text-[11px] text-muted">
              Defina sua meta de custo por compra e acompanhe rodadas isoladas por anúncio
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:bg-elevated hover:text-fg"
            aria-label="Fechar janela de testes e limites"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Sub-navigation */}
        <div className="flex gap-2 border-b border-line bg-elevated/40 px-5 py-2">
          <button
            type="button"
            onClick={() => setTab("meta")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              tab === "meta"
                ? "bg-primary text-white"
                : "text-muted hover:bg-elevated hover:text-fg",
            )}
          >
            <SlidersHorizontal className="size-3.5" /> Meta de CPA e referências
          </button>
          <button
            type="button"
            onClick={() => setTab("rodadas")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              tab === "rodadas"
                ? "bg-primary text-white"
                : "text-muted hover:bg-elevated hover:text-fg",
            )}
          >
            <FlaskConical className="size-3.5" /> Rodadas de teste ({testRounds.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {tab === "meta" ? (
            <form onSubmit={saveProfile} className="space-y-4">
              {campaignIdFromProfile(profile) ? <DiagnosticoOfferBaseline profile={profile} onChange={setProfile} observed={observed}/> : <p className="rounded-lg border border-line p-2 text-muted">Selecione uma campanha e a visão UTM exata para configurar as referências por oferta. Abaixo estão as metas gerais do dashboard.</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Receita líquida por compra (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    disabled={!!profile.benchmarks.lowTicket && profile.benchmarks.lowTicket.receiptMode !== "net"}
                    min="0"
                    value={profile.netRevenuePerOrder ?? ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        netRevenuePerOrder: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="Ex.: 41.20"
                  />
                </div>

                <div>
                  <label className="label">Meta direta de custo por compra — CPA alvo (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    value={profile.cpaTarget ?? ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        cpaTarget: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="Opcional: calcula pela margem se vazio"
                  />
                </div>

                <div>
                  <label className="label">Margem líquida desejada (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    className="input"
                    value={profile.targetMarginPct}
                    onChange={(e) =>
                      setProfile({ ...profile, targetMarginPct: Number(e.target.value || 0) })
                    }
                  />
                </div>

                <div>
                  <label className="label">Impostos e outros custos extras por venda (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    className="input"
                    value={profile.additionalVariableCost}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        additionalVariableCost: Number(e.target.value || 0),
                      })
                    }
                  />
                </div>

                <div>
                  <label className="label">Teto de teste por anúncio (R$)</label>
                  <input
                    type="number"
                    step="1"
                    className="input"
                    value={profile.adTestLimit ?? ""}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        adTestLimit: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    placeholder="Automático = 1,5x CPA alvo"
                  />
                </div>

                <div>
                  <label className="label">Multiplicador / imposto de mídia (ex.: 1 ou 1.12)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    className="input"
                    value={profile.mediaCostMultiplier}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        mediaCostMultiplier: Math.max(1, Number(e.target.value || 1)),
                      })
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-elevated/40 p-3 sm:grid-cols-3">
                <div>
                  <span className="text-[11px] text-muted">CPA de equilíbrio</span>
                  <p className="metric font-bold text-fg">
                    {previewEcon.cpaBreakEven !== null
                      ? formatCurrency(previewEcon.cpaBreakEven)
                      : "Informe receita líquida"}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-muted">Meta de CPA ativa</span>
                  <p className="metric font-bold text-positive">
                    {previewEcon.cpaTarget !== null
                      ? formatCurrency(previewEcon.cpaTarget)
                      : "Não definida"}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-muted">Limite padrão por anúncio</span>
                  <p className="metric font-bold text-fg">
                    {previewEcon.adTestLimitEffective !== null
                      ? formatCurrency(previewEcon.adTestLimitEffective)
                      : "—"}
                  </p>
                </div>
              </div>

              {!profile.benchmarks.lowTicket && <div className="rounded-xl border border-line bg-elevated/25 p-3">
                <button
                  type="button"
                  onClick={() => setShowRefs((v) => !v)}
                  className="flex w-full items-center justify-between text-left font-semibold text-fg"
                >
                  <span>Referências editáveis de triagem (apenas orientação, nunca pausa automática)</span>
                  <span className="text-primary">{showRefs ? "Ocultar" : "Ajustar"}</span>
                </button>
                {showRefs && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-4">
                    <div>
                      <label className="label">Custo/visita alto (R$)</label>
                      <input
                        type="number"
                        step="0.1"
                        className="input"
                        disabled={!!profile.benchmarks.lowTicket}
                        value={profile.benchmarks.costPerVisitWarnHigh ?? 1.5}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              costPerVisitWarnHigh: Number(e.target.value || 1.5),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">CPM atenção (R$)</label>
                      <input
                        type="number"
                        step="1"
                        className="input"
                        value={profile.benchmarks.cpmBadHigh}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              cpmBadHigh: Number(e.target.value || 45),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">CTR de link mínimo (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        className="input"
                        value={profile.benchmarks.ctrLinkWarnLow}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              ctrLinkWarnLow: Number(e.target.value || 1),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">CPC de link alto (R$)</label>
                      <input
                        type="number"
                        step="0.05"
                        className="input"
                        value={profile.benchmarks.cpcLinkWarnHigh ?? 1.2}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              cpcLinkWarnHigh: Number(e.target.value || 1.2),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">Hook mínimo (%)</label>
                      <input
                        type="number"
                        step="1"
                        className="input"
                        value={profile.benchmarks.hookRateBadLow ?? 20}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              hookRateBadLow: Number(e.target.value || 20),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">Chegada na página (%)</label>
                      <input
                        type="number"
                        step="1"
                        className="input"
                        value={profile.benchmarks.connectRateWarnLow}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              connectRateWarnLow: Number(e.target.value || 60),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">Visitas → IC (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        className="input"
                        value={profile.benchmarks.pageToIcBadLow ?? 5}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              pageToIcBadLow: Number(e.target.value || 5),
                            },
                          })
                        }
                      />
                    </div>
                    <div>
                      <label className="label">IC → Compra (%)</label>
                      <input
                        type="number"
                        step="1"
                        className="input"
                        value={profile.benchmarks.icToPurchaseBadLow ?? 10}
                        onChange={(e) =>
                          setProfile({
                            ...profile,
                            benchmarks: {
                              ...profile.benchmarks,
                              icToPurchaseBadLow: Number(e.target.value || 10),
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                )}
              </div>}

              <div className="grid grid-cols-2 gap-2 rounded-xl border border-line p-3">
                <div><span className="text-muted">ROAS líquido de equilíbrio</span><p className="font-semibold">{previewEcon.roasBreakEven ?? "—"}</p></div>
                <div><span className="text-muted">ROAS líquido para meta</span><p className="font-semibold">{previewEcon.roasTarget ?? "—"}</p></div>
                {previewEcon.unviableReason && <p className="col-span-2 text-negative">{previewEcon.unviableReason}</p>}
              </div>
              {profileMsg && (
                <p role="status" className={cn("text-xs", profileSaved ? "text-positive" : "text-chart-amber")}>
                  {profileMsg}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={onClose}>
                  Fechar
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
                  <Save className="size-3.5" />{" "}
                  {savingProfile ? "Salvando…" : "Salvar meta e referências"}
                </Button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {!migration009Applied && (
                <div className="rounded-xl border border-chart-amber/35 bg-chart-amber/10 p-3 text-xs text-fg">
                  <strong className="text-chart-amber">Banco pendente:</strong> execute{" "}
                  <code>supabase/migrations/009_diagnostico_v2_rounds.sql</code> para persistir
                  rodadas de teste no Supabase.
                </div>
              )}

              {testRounds.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-fg">Rodadas cadastradas</h3>
                    <Button variant="ghost" size="sm" onClick={resetRoundForm}>
                      <Plus className="size-3.5" /> Nova rodada
                    </Button>
                  </div>
                  <div className="space-y-1.5">
                    {testRounds.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-elevated/35 px-3 py-2"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-fg">{r.name}</span>
                            <Badge tone={r.status === "running" ? "positive" : "neutral"}>
                              {r.status === "running"
                                ? "Em andamento"
                                : r.status === "completed"
                                  ? "Concluída"
                                  : r.status === "paused"
                                    ? "Pausada"
                                    : "Inconclusiva"}
                            </Badge>
                          </div>
                          <p className="text-[11px] text-muted">
                            Início {r.startedAt} • {r.participantAdKeys.length} anúncio(s) • Limite{" "}
                            {r.adSpendLimit !== null ? `${formatCurrency(r.adSpendLimit)}/anúncio` : "livre"}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              onSelectRound(r.id);
                              onClose();
                            }}
                          >
                            Aplicar filtro
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => loadRoundIntoForm(r)}
                          >
                            Editar
                          </Button>
                          <button
                            type="button"
                            onClick={() => removeRound(r.id)}
                            className="rounded p-1 text-muted hover:text-negative"
                            aria-label={`Excluir rodada ${r.name}`}
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <form onSubmit={saveRound} className="space-y-3 rounded-xl border border-line bg-elevated/25 p-3.5">
                <h3 className="text-xs font-semibold text-fg">
                  {editingRoundId ? "Editar rodada de teste" : "Cadastrar nova rodada de teste"}
                </h3>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Nome da rodada</label>
                    <input
                      className="input"
                      required
                      value={roundName}
                      onChange={(e) => setRoundName(e.target.value)}
                      placeholder="Ex.: Rodada 01 — Criativos Vídeo"
                    />
                  </div>
                  <div>
                    <label className="label">Status</label>
                    <select
                      className="select"
                      value={roundStatus}
                      onChange={(e) =>
                        setRoundStatus(e.target.value as DiagnosticTestRound["status"])
                      }
                    >
                      <option value="running">Em andamento</option>
                      <option value="completed">Concluída</option>
                      <option value="paused">Pausada</option>
                      <option value="inconclusive">Inconclusiva</option>
                    </select>
                  </div>
                  <div>
                    <label className="label">Data de início</label>
                    <input
                      type="date"
                      className="input"
                      required
                      value={startedAt}
                      onChange={(e) => setStartedAt(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="label">Data de encerramento (opcional)</label>
                    <input
                      type="date"
                      className="input"
                      value={endedAt}
                      onChange={(e) => setEndedAt(e.target.value)}
                    />
                  </div>
                </div>

                {/* Optional calculator helper */}
                <div className="rounded-lg border border-line/80 bg-surface/60 p-2.5">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-fg">
                    <Calculator className="size-3.5 text-primary" /> Planejador opcional (ex.: R$ 6/dia × 3 dias × 3 anúncios)
                  </p>
                  <div className="grid items-end gap-2 sm:grid-cols-3">
                    <div>
                      <label className="label">Orçamento diário/anúncio (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        className="input"
                        value={dailyPerAd}
                        onChange={(e) => setDailyPerAd(e.target.value)}
                        placeholder="Ex.: 6"
                      />
                    </div>
                    <div>
                      <label className="label">Dias planejados</label>
                      <input
                        type="number"
                        min="1"
                        className="input"
                        value={plannedDays}
                        onChange={(e) => setPlannedDays(e.target.value)}
                        placeholder="Ex.: 3"
                      />
                    </div>
                    <Button variant="secondary" size="sm" onClick={applyBudgetCalculation}>
                      Preencher tetos
                    </Button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="label">Teto por anúncio (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      value={adSpendLimit}
                      onChange={(e) => setAdSpendLimit(e.target.value)}
                      placeholder="Ex.: 18"
                    />
                  </div>
                  <div>
                    <label className="label">Teto total da rodada (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      value={totalSpendLimit}
                      onChange={(e) => setTotalSpendLimit(e.target.value)}
                      placeholder="Ex.: 54"
                    />
                  </div>
                  <div>
                    <label className="label">Meta de CPA da rodada (R$)</label>
                    <input
                      type="number"
                      step="0.01"
                      className="input"
                      value={roundCpaTarget}
                      onChange={(e) => setRoundCpaTarget(e.target.value)}
                      placeholder="Herda do produto se vazio"
                    />
                  </div>
                </div>

                <div>
                  <label className="label">
                    Anúncios participantes ({selectedAdKeys.length} selecionados — vinculados por ID)
                  </label>
                  <div className="mt-1 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-line bg-app/50 p-2">
                    {allCandidateAds.length === 0 ? (
                      <p className="text-[11px] text-muted">
                        Nenhum anúncio carregado neste período para vincular.
                      </p>
                    ) : (
                      allCandidateAds.map((ad) => {
                        const checked = selectedAdKeys.includes(ad.compositeKey);
                        return (
                          <label
                            key={ad.compositeKey}
                            className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-[11px] hover:bg-elevated/60"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedAdKeys((prev) =>
                                    e.target.checked
                                      ? [...prev, ad.compositeKey]
                                      : prev.filter((k) => k !== ad.compositeKey),
                                  )
                                }
                              />
                              <span className="truncate font-medium text-fg">{ad.adName}</span>
                            </span>
                            <span className="shrink-0 text-[10px] text-muted">
                              {ad.adAccountName} • {ad.adId.slice(-6)}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>

                <div>
                  <label className="label">Hipótese do teste (opcional)</label>
                  <input
                    className="input"
                    value={roundHypothesis}
                    onChange={(e) => setRoundHypothesis(e.target.value)}
                    placeholder="O que esta rodada está validando?"
                  />
                </div>

                {roundMsg && <p className="text-xs text-chart-amber">{roundMsg}</p>}

                <div className="flex justify-end gap-2">
                  {editingRoundId && (
                    <Button variant="ghost" size="sm" onClick={resetRoundForm}>
                      Cancelar edição
                    </Button>
                  )}
                  <Button type="submit" variant="primary" size="sm" disabled={savingRound}>
                    <Save className="size-3.5" />{" "}
                    {savingRound ? "Salvando…" : editingRoundId ? "Atualizar rodada" : "Criar rodada"}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


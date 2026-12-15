"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { computeProductEconomics, REFERENCE_TEMPLATES } from "@/lib/diagnostico/profiles";
import type {
  DiagnosticExperimentRow,
  PersonaHookHypothesis,
  ProductFinancialProfileInput,
} from "@/lib/diagnostico/types";
import { formatCurrency, formatRoas } from "@/lib/utils";
import { HELP_DICTIONARY } from "./diagnostico-help";

function getLocalStorageSnapshot(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function DiagnosticoLearnTab({
  hypotheses,
}: {
  hypotheses: PersonaHookHypothesis[];
}) {
  const [search, setSearch] = useState("");
  const entries = Object.values(HELP_DICTIONARY).filter((d) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      d.term.toLowerCase().includes(q) ||
      d.meaning.toLowerCase().includes(q) ||
      d.formula.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      {/* Hipóteses de Criativos & Persona */}
      <Card>
        <CardHeader
          title="Hipóteses Práticas para Seu Funil Atual"
          description="Geradas de forma 100% determinística com base nas taxas reais do período (sem IA externa)"
        />
        <div className="grid gap-3 p-5 md:grid-cols-2">
          {hypotheses.map((h) => (
            <div
              key={h.id}
              className="rounded-xl border border-line bg-elevated/35 p-4 text-xs leading-relaxed"
            >
              <div className="flex items-center justify-between gap-2">
                <Badge tone={h.confidence === "alta" ? "positive" : "primary"}>
                  <Lightbulb className="size-3" /> {h.category.toUpperCase()} · Confiança{" "}
                  {h.confidence}
                </Badge>
              </div>
              <h3 className="mt-2 text-sm font-semibold text-fg">{h.title}</h3>
              <p className="mt-1 text-muted">{h.observation}</p>
              <p className="mt-2 text-fg/90">
                <strong>Hipótese:</strong> {h.hypothesis}
              </p>
              <p className="mt-1 text-positive">
                <strong>Próximo teste:</strong> {h.suggestedTest}
              </p>
            </div>
          ))}
        </div>
      </Card>

      {/* Guia Aprender Métricas */}
      <Card>
        <CardHeader
          title="Aprender Métricas e Fórmulas do Sistema"
          description="Explicações diretas em português com fórmula exata, faixa saudável e causa comum de queda"
          action={
            <input
              className="input h-8 w-56 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar métrica (ex.: Connect, CPA)…"
            />
          }
        />
        <div className="grid gap-3 p-5 md:grid-cols-2">
          {entries.map((item) => (
            <div
              key={item.key}
              className="rounded-xl border border-line bg-elevated/30 p-4 text-xs leading-relaxed"
            >
              <div className="flex items-center gap-2">
                <BookOpen className="size-3.5 text-primary" />
                <h3 className="text-sm font-semibold text-fg">{item.term}</h3>
              </div>
              <code className="mt-1.5 inline-block rounded bg-app px-2 py-0.5 font-mono text-[11px] text-primary">
                {item.formula}
              </code>
              <p className="mt-2 text-fg/90">{item.meaning}</p>
              <p className="mt-1.5 text-positive">
                <strong>Bom:</strong> {item.healthyRange}
              </p>
              <p className="mt-1 text-chart-amber">
                <strong>Queda comum:</strong> {item.dropCause}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

export function DiagnosticoTestsAndLimitsTab({
  dashboardId,
  initialProfile,
  experiments,
  migration008Applied,
}: {
  dashboardId: string | null;
  initialProfile: ProductFinancialProfileInput;
  experiments: DiagnosticExperimentRow[];
  migration008Applied: boolean;
}) {
  const router = useRouter();
  const storageKey = `rrbfy_diag_profile_${dashboardId ?? "default"}`;

  const localSavedRaw = useSyncExternalStore(
    () => () => {},
    () => getLocalStorageSnapshot(storageKey),
    () => null,
  );

  const [profile, setProfile] = useState<ProductFinancialProfileInput>(initialProfile);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Novo experimento
  const [expOpen, setExpOpen] = useState(false);
  const [hypothesis, setHypothesis] = useState("");
  const [creativeName, setCreativeName] = useState("");
  const [hookDescription, setHookDescription] = useState("");
  const [personaTarget, setPersonaTarget] = useState("");
  const [pageVersion, setPageVersion] = useState("");
  const [maxInvestment, setMaxInvestment] = useState("");
  const [expLoading, setExpLoading] = useState(false);

  const previewEconomics = computeProductEconomics(
    profile,
    0,
    0,
    0,
    null,
    profile.netRevenuePerOrder,
  );

  function loadTemplate(key: "renave_na_pratica" | "carro_usado_sem_cilada") {
    const tpl = REFERENCE_TEMPLATES[key];
    setProfile({
      ...tpl,
      dashboardId,
      isReferenceActivated: true,
    });
    setSaveMessage(
      `Template "${tpl.productName}" carregado no formulário deste dashboard. Informe a receita líquida L e salve para confirmar.`,
    );
  }

  function applyLocalFallback() {
    if (!localSavedRaw) return;
    try {
      const parsed = JSON.parse(localSavedRaw) as ProductFinancialProfileInput;
      setProfile(parsed);
      setSaveMessage("Perfil financeiro local restaurado do navegador.");
    } catch {
      /* ignore invalid JSON */
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);

    try {
      window.localStorage.setItem(storageKey, JSON.stringify(profile));
    } catch {
      /* ignore storage errors */
    }

    const res = await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_profile",
        dashboardId,
        ...profile,
      }),
    }).catch(() => null);

    setSaving(false);

    if (!res || !res.ok) {
      setSaveMessage(
        "Erro ao gravar no banco — alterações preservadas localmente neste navegador.",
      );
      return;
    }

    const json = (await res.json()) as { ok?: boolean; migrationPending?: boolean };
    if (json.migrationPending) {
      setSaveMessage(
        "Configuração salva no navegador (execute supabase/migrations/008_diagnostico_module.sql no Supabase para persistir na nuvem).",
      );
    } else {
      setSaveMessage("Perfil financeiro, metas e limites salvos com sucesso.");
      router.refresh();
    }
  }

  async function createExperiment(e: React.FormEvent) {
    e.preventDefault();
    if (!hypothesis.trim()) return;
    setExpLoading(true);
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_experiment",
        dashboardId,
        hypothesis,
        creativeName,
        hookDescription,
        personaTarget,
        pageVersion,
        maxInvestment,
      }),
    }).catch(() => null);
    setExpLoading(false);
    setHypothesis("");
    setCreativeName("");
    setHookDescription("");
    setPersonaTarget("");
    setPageVersion("");
    setMaxInvestment("");
    setExpOpen(false);
    router.refresh();
  }

  async function updateExperimentStatus(
    id: string,
    outcomeStatus: DiagnosticExperimentRow["outcomeStatus"],
  ) {
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update_experiment", id, outcomeStatus }),
    }).catch(() => null);
    router.refresh();
  }

  async function deleteExperiment(id: string) {
    await fetch("/api/diagnostico/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete_experiment", id }),
    }).catch(() => null);
    router.refresh();
  }

  return (
    <div className="space-y-5">
      {/* Templates de Referência Isolados (somente por confirmação explícita) */}
      <Card>
        <CardHeader
          title="Perfis de Referência Opcionais (Isolados por Dashboard)"
          description="Nunca são mesclados automaticamente entre Renave na Prática e Carro Usado Sem Cilada. Só entram em vigor após sua confirmação."
          action={
            localSavedRaw && !migration008Applied ? (
              <Button variant="secondary" size="sm" onClick={applyLocalFallback}>
                Restaurar perfil local
              </Button>
            ) : null
          }
        />
        <div className="grid gap-3 p-5 md:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-elevated/35 p-4 text-xs">
            <div>
              <p className="font-semibold text-fg">Renave na Prática</p>
              <p className="mt-0.5 text-muted">
                Planos sugeridos R$ 47 / R$ 97 · Referência não ativada automaticamente
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => loadTemplate("renave_na_pratica")}
            >
              Carregar neste dashboard
            </Button>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-elevated/35 p-4 text-xs">
            <div>
              <p className="font-semibold text-fg">Carro Usado Sem Cilada</p>
              <p className="mt-0.5 text-muted">
                Planos sugeridos R$ 37 / R$ 67 / R$ 97 · Isolado por dashboard
              </p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => loadTemplate("carro_usado_sem_cilada")}
            >
              Carregar neste dashboard
            </Button>
          </div>
        </div>
      </Card>

      {/* Formulário Econômico & Limites de Teste */}
      <Card>
        <CardHeader
          title="Economia Unitária, Metas e Tetos de Teste"
          description="Fórmulas: CPA Break-even = (L − C) / F · CPA Alvo = [L × (1 − m) − C] / F"
        />
        <form onSubmit={saveProfile} className="space-y-4 p-5 text-xs">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="label">Nome do Produto neste Dashboard</label>
              <input
                className="input"
                value={profile.productName}
                onChange={(e) =>
                  setProfile({ ...profile, productName: e.target.value })
                }
              />
            </div>

            <div>
              <label className="label">Receita Líquida Unitária (L) pós-taxas (R$)</label>
              <input
                type="number"
                step="0.01"
                className="input"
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
              <label className="label">Margem Líquida Desejada m (%)</label>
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
              <label className="label">Custo Variável Adicional C por venda (R$)</label>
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
              <label className="label">Fator Custo de Mídia F (ex.: 1 ou 1.12)</label>
              <input
                type="number"
                step="0.001"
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

            <div>
              <label className="label">Teto de Teste por Anúncio (R$)</label>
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
                placeholder="Automático: 1,5x CPA alvo"
              />
            </div>

            <div>
              <label className="label">Teto de Teste por Campanha (R$)</label>
              <input
                type="number"
                step="1"
                className="input"
                value={profile.campaignTestLimit ?? ""}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    campaignTestLimit: e.target.value ? Number(e.target.value) : null,
                  })
                }
                placeholder="Automático: 3x CPA alvo"
              />
            </div>

            <div>
              <label className="label">Janela de Atribuição (dias)</label>
              <input
                type="number"
                min="1"
                max="30"
                className="input"
                value={profile.attributionWindowDays}
                onChange={(e) =>
                  setProfile({
                    ...profile,
                    attributionWindowDays: Number(e.target.value || 7),
                  })
                }
              />
            </div>
          </div>

          {/* Preview ao vivo da matemática */}
          <div className="grid gap-3 rounded-xl border border-line bg-elevated/40 p-4 sm:grid-cols-4">
            <div>
              <span className="text-muted">CPA Break-Even</span>
              <p className="metric mt-0.5 text-sm font-bold text-fg">
                {previewEconomics.cpaBreakEven !== null
                  ? formatCurrency(previewEconomics.cpaBreakEven)
                  : "Informe L"}
              </p>
            </div>
            <div>
              <span className="text-muted">CPA Alvo ({profile.targetMarginPct}%)</span>
              <p className="metric mt-0.5 text-sm font-bold text-positive">
                {previewEconomics.cpaTarget !== null
                  ? formatCurrency(previewEconomics.cpaTarget)
                  : "Inviável / Indef."}
              </p>
            </div>
            <div>
              <span className="text-muted">ROAS Break-Even / Alvo</span>
              <p className="metric mt-0.5 text-sm font-bold text-fg">
                {previewEconomics.roasBreakEven !== null
                  ? formatRoas(previewEconomics.roasBreakEven)
                  : "—"}{" "}
                /{" "}
                {previewEconomics.roasTarget !== null
                  ? formatRoas(previewEconomics.roasTarget)
                  : "—"}
              </p>
            </div>
            <div>
              <span className="text-muted">Teto Anúncio / Campanha</span>
              <p className="metric mt-0.5 text-sm font-bold text-fg">
                {previewEconomics.adTestLimitEffective !== null
                  ? formatCurrency(previewEconomics.adTestLimitEffective)
                  : "—"}{" "}
                /{" "}
                {previewEconomics.campaignTestLimitEffective !== null
                  ? formatCurrency(previewEconomics.campaignTestLimitEffective)
                  : "—"}
              </p>
            </div>
          </div>

          {previewEconomics.isUnviable && (
            <p className="rounded-lg border border-negative/40 bg-negative/10 p-3 text-negative">
              {previewEconomics.unviableReason}
            </p>
          )}

          {saveMessage && (
            <p className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 p-3 text-positive">
              <CheckCircle2 className="size-4 shrink-0" />
              {saveMessage}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={saving}>
              <Save /> {saving ? "Salvando…" : "Salvar perfil econômico"}
            </Button>
          </div>
        </form>
      </Card>

      {/* Diário de Experimentos / Hipóteses */}
      <Card>
        <CardHeader
          title="Diário de Testes e Hipóteses (Criativos e Páginas)"
          description="Registre qual gancho, persona e versão de página está em teste; usado na janela 'Desde o início do teste'"
          action={
            <Button size="sm" onClick={() => setExpOpen((v) => !v)}>
              <Plus /> Registrar novo teste
            </Button>
          }
        />

        {expOpen && (
          <form
            onSubmit={createExperiment}
            className="grid gap-3 border-b border-line bg-elevated/25 p-5 text-xs sm:grid-cols-2"
          >
            <div className="sm:col-span-2">
              <label className="label">Hipótese do teste *</label>
              <input
                required
                className="input"
                value={hypothesis}
                onChange={(e) => setHypothesis(e.target.value)}
                placeholder="Ex.: Abrir o vídeo mostrando o prejuízo da taxa no IPVA aumenta Hook Rate > 30%"
              />
            </div>
            <div>
              <label className="label">Nome do criativo / campanha</label>
              <input
                className="input"
                value={creativeName}
                onChange={(e) => setCreativeName(e.target.value)}
                placeholder="Ex.: AD-04 Gancho Multa"
              />
            </div>
            <div>
              <label className="label">Persona-alvo & Público atraído</label>
              <input
                className="input"
                value={personaTarget}
                onChange={(e) => setPersonaTarget(e.target.value)}
                placeholder="Ex.: Comprador de carro usado particular"
              />
            </div>
            <div>
              <label className="label">Versão da página</label>
              <input
                className="input"
                value={pageVersion}
                onChange={(e) => setPageVersion(e.target.value)}
                placeholder="Ex.: LP v2 (comparativo 3 planos)"
              />
            </div>
            <div>
              <label className="label">Orçamento máximo previsto (R$)</label>
              <input
                type="number"
                className="input"
                value={maxInvestment}
                onChange={(e) => setMaxInvestment(e.target.value)}
                placeholder="Ex.: 150"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Gancho nos primeiros 3s / Mudança feita</label>
              <input
                className="input"
                value={hookDescription}
                onChange={(e) => setHookDescription(e.target.value)}
                placeholder="Ex.: Texto grande amarelo + prova documental nos primeiros 2s"
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="secondary" onClick={() => setExpOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={expLoading}>
                <FlaskConical /> {expLoading ? "Salvando…" : "Salvar experimento"}
              </Button>
            </div>
          </form>
        )}

        <div className="divide-y divide-line/60 p-5 text-xs">
          {experiments.length === 0 ? (
            <p className="py-6 text-center text-muted">
              Nenhum experimento registrado ainda neste dashboard.
            </p>
          ) : (
            experiments.map((exp) => (
              <div
                key={exp.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{exp.hypothesis}</span>
                    {exp.creativeName && <Badge tone="primary">{exp.creativeName}</Badge>}
                    {exp.pageVersion && <Badge tone="neutral">{exp.pageVersion}</Badge>}
                  </div>
                  <p className="text-muted">
                    Início: {exp.startedAt}
                    {exp.personaTarget ? ` · Persona: ${exp.personaTarget}` : ""}
                    {exp.hookDescription ? ` · Gancho: ${exp.hookDescription}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    className="input h-8 w-auto text-xs"
                    value={exp.outcomeStatus}
                    onChange={(e) =>
                      updateExperimentStatus(
                        exp.id,
                        e.target.value as DiagnosticExperimentRow["outcomeStatus"],
                      )
                    }
                  >
                    <option value="running">Em andamento</option>
                    <option value="promising">Promissor</option>
                    <option value="winner">Vencedor</option>
                    <option value="paused">Pausado</option>
                    <option value="inconclusive">Inconclusivo</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => deleteExperiment(exp.id)}
                    className="grid size-7 place-items-center rounded text-muted hover:bg-negative/10 hover:text-negative"
                    title="Remover experimento"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Database,
  FlaskConical,
  Layers,
  Plug,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { Card, Badge } from "@/components/ui/card";
import { Button, buttonClasses } from "@/components/ui/button";
import type { DiagnosticoPayload } from "@/lib/data/diagnostico";
import type {
  AttributionViewMode,
  DiagnosticExperienceMode,
  PeriodPreset,
} from "@/lib/diagnostico/types";
import { cn, formatCurrency, formatPercent, formatRoas } from "@/lib/utils";
import { MetricHelpButton } from "./diagnostico-help";
import { DiagnosticoFunnelAndDaily } from "./diagnostico-funnel-daily";
import { DiagnosticoStagesGrid } from "./diagnostico-stages";
import { DiagnosticoHierarchy } from "./diagnostico-hierarchy";
import {
  DiagnosticoLearnTab,
  DiagnosticoTestsAndLimitsTab,
} from "./diagnostico-learn-and-tests";

type SubTab = "visao_geral" | "campanhas" | "testes" | "aprender";

const PRESET_LABELS: { value: PeriodPreset; label: string }[] = [
  { value: "last_3_delivery_days", label: "Últimos 3 dias com entrega" },
  { value: "last_7_delivery_days", label: "Últimos 7 dias com entrega" },
  { value: "last_30d", label: "Últimos 30 dias" },
  { value: "since_test_start", label: "Desde início do teste" },
  { value: "last_active_period", label: "Último período ativo" },
  { value: "custom", label: "Personalizado" },
];

const TRUST_BADGE: Record<
  DiagnosticoPayload["report"]["dataQuality"]["overallTrustLabel"],
  { label: string; tone: "positive" | "warning" | "lilac" | "negative" }
> = {
  confiavel: { label: "Leitura Confiável", tone: "positive" },
  parcial: { label: "Leitura Parcial (ver notas)", tone: "warning" },
  amostra_insuficiente: { label: "Amostra Inicial (Cautela)", tone: "lilac" },
  acao_necessaria_integracao: {
    label: "Atenção na Integração Hotmart",
    tone: "negative",
  },
};

export function DiagnosticoView({ data }: { data: DiagnosticoPayload }) {
  const router = useRouter();
  const { current } = useDashboards();
  const {
    report,
    filters,
    accounts,
    experiments,
    migration008Applied,
    telemetryTokenId,
    activeHotmartWebhook,
  } = data;

  const [tab, setTab] = useState<SubTab>("visao_geral");
  const [mode, setMode] = useState<DiagnosticExperienceMode>(filters.mode);
  const [preset, setPreset] = useState<PeriodPreset>(filters.preset);
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const [conta, setConta] = useState(filters.conta);
  const [view, setView] = useState<AttributionViewMode>(filters.view);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const [hotmartModalOpen, setHotmartModalOpen] = useState(false);
  const [hotmartClientId, setHotmartClientId] = useState(
    activeHotmartWebhook?.clientId ?? "",
  );
  const [hotmartClientSecret, setHotmartClientSecret] = useState("");
  const [hotmartBasicToken, setHotmartBasicToken] = useState("");
  const [hotmartSaving, setHotmartSaving] = useState(false);
  const [hotmartModalError, setHotmartModalError] = useState<string | null>(null);
  const [hotmartModalSuccess, setHotmartModalSuccess] = useState<string | null>(null);

  const showAdvanced = mode === "avancado";

  function applyQuery(next: {
    preset?: PeriodPreset;
    from?: string;
    to?: string;
    conta?: string;
    view?: AttributionViewMode;
    mode?: DiagnosticExperienceMode;
  }) {
    const p = next.preset ?? preset;
    const f = next.from ?? from;
    const t = next.to ?? to;
    const c = next.conta ?? conta;
    const v = next.view ?? view;
    const m = next.mode ?? mode;
    const params = new URLSearchParams();
    params.set("preset", p);
    if (p === "custom") {
      params.set("from", f);
      params.set("to", t);
    }
    if (c !== "all") params.set("conta", c);
    params.set("view", v);
    params.set("mode", m);
    router.push(`/diagnostico?${params.toString()}`);
  }

  async function syncNow() {
    setSyncing(true);
    setSyncMsg(null);
    const res = await fetch("/api/meta/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        since: filters.from,
        until: filters.to,
        dashboardId: current?.id ?? null,
      }),
    }).catch(() => null);
    setSyncing(false);

    if (!res || !res.ok) {
      setSyncMsg("Falha de rede ao sincronizar fontes.");
      return;
    }

    const json = (await res.json()) as {
      ok?: boolean;
      syncedRows?: number;
      hotmartSynced?: number;
      hotmartError?: string | null;
      message?: string;
    };
    if (json.hotmartError) {
      setSyncMsg(
        `Meta Ads sincronizado (${json.syncedRows ?? 0} linhas). O Webhook em tempo real continua ativo; na API de histórico da Hotmart: ${json.hotmartError}`,
      );
    } else {
      setSyncMsg(
        `Sincronizado: ${json.syncedRows ?? 0} linhas Meta Ads · ${json.hotmartSynced ?? 0} pedidos Hotmart.`,
      );
    }
    router.refresh();
  }

  function openHotmartModal() {
    setHotmartClientId(activeHotmartWebhook?.clientId ?? "");
    setHotmartClientSecret("");
    setHotmartBasicToken("");
    setHotmartModalError(null);
    setHotmartModalSuccess(null);
    setHotmartModalOpen(true);
  }

  async function saveHotmartApiFix(actionMode: "verify" | "clear") {
    if (!activeHotmartWebhook?.id) return;
    setHotmartSaving(true);
    setHotmartModalError(null);
    setHotmartModalSuccess(null);

    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        actionMode === "clear"
          ? {
              action: "update_webhook",
              id: activeHotmartWebhook.id,
              clear_api_credentials: true,
            }
          : {
              action: "update_webhook",
              id: activeHotmartWebhook.id,
              verify_hotmart: true,
              client_id: hotmartClientId,
              client_secret: hotmartClientSecret,
              basic_token: hotmartBasicToken,
            },
      ),
    }).catch(() => null);

    setHotmartSaving(false);

    if (!res) {
      setHotmartModalError("Falha de rede ao salvar credenciais.");
      return;
    }

    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };

    if (!res.ok || !json.ok) {
      setHotmartModalError(
        json.error ?? "Não foi possível validar as credenciais na API Hotmart.",
      );
      return;
    }

    if (actionMode === "clear") {
      setHotmartModalSuccess(
        "Modo somente Webhook ativado. Seu Webhook em tempo real continua recebendo vendas e testes normalmente.",
      );
      setTimeout(() => {
        setHotmartModalOpen(false);
        router.refresh();
      }, 900);
      return;
    }

    setHotmartModalSuccess(
      "API oficial da Hotmart validada com sucesso! Atualizando histórico…",
    );
    await fetch("/api/hotmart/sync", { method: "POST" }).catch(() => null);
    setTimeout(() => {
      setHotmartModalOpen(false);
      router.refresh();
    }, 900);
  }

  const activeApproved =
    report.attributionView === "fallback_commercial"
      ? report.summary.commercialCheckoutsApproved
      : report.attributionView === "meta_pixel"
        ? (report.summary.metaPurchases ?? 0)
        : report.summary.exactCheckoutsApproved;

  const activeRevenue =
    report.attributionView === "fallback_commercial"
      ? report.summary.commercialNetRevenue
      : report.attributionView === "meta_pixel"
        ? (report.summary.metaPurchaseValue ?? 0)
        : report.summary.exactNetRevenue;

  const activeCpa =
    report.attributionView === "fallback_commercial"
      ? report.summary.commercialCpa
      : report.attributionView === "meta_pixel"
        ? report.summary.metaCpa
        : report.summary.exactCpa;

  const activeRoas =
    report.attributionView === "fallback_commercial"
      ? report.summary.commercialRoas
      : report.attributionView === "meta_pixel"
        ? report.summary.metaRoas
        : report.summary.exactRoas;

  const trustMeta = TRUST_BADGE[report.dataQuality.overallTrustLabel];
  const hotmartApiError = report.hotmartHealth.api.status === "auth_error";
  const hotmartWebhookHealthy = report.hotmartHealth.webhook.status === "healthy";

  return (
    <div className="space-y-5">
      {/* Barra Superior de Controles */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold text-fg">
                Diagnóstico Consultivo de Funil & Unit Economics
              </h1>
              <Badge tone="primary">{report.dashboardName}</Badge>
              <Badge tone={trustMeta.tone}>{trustMeta.label}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted">
              Período resolvido: <strong className="text-fg">{report.since}</strong> a{" "}
              <strong className="text-fg">{report.until}</strong> ({report.deliveryDaysCount}{" "}
              dia(s) com entrega em {report.calendarDaysCount} dia(s) corridos)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch Simples vs Avançado */}
            <div className="inline-flex rounded-lg border border-line bg-app p-0.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode("simples");
                  applyQuery({ mode: "simples" });
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 font-medium transition-colors",
                  mode === "simples" ? "bg-primary text-white" : "text-muted hover:text-fg",
                )}
              >
                Modo Simples
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("avancado");
                  applyQuery({ mode: "avancado" });
                }}
                className={cn(
                  "rounded-md px-2.5 py-1 font-medium transition-colors",
                  mode === "avancado" ? "bg-primary text-white" : "text-muted hover:text-fg",
                )}
              >
                Modo Avançado
              </button>
            </div>

            <Button size="sm" onClick={syncNow} disabled={syncing}>
              <RefreshCw className={syncing ? "animate-spin" : ""} />
              {syncing ? "Sincronizando…" : "Sincronizar agora"}
            </Button>
          </div>
        </div>

        {/* Filtros de Janela de Entrega, Conta e Visão de Atribuição */}
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-3.5 text-xs">
          <div>
            <label className="label">Janela de entrega</label>
            <select
              className="input h-8 w-auto text-xs"
              value={preset}
              onChange={(e) => {
                const next = e.target.value as PeriodPreset;
                setPreset(next);
                if (next !== "custom") applyQuery({ preset: next });
              }}
            >
              {PRESET_LABELS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {preset === "custom" && (
            <>
              <div>
                <label className="label">De</label>
                <input
                  type="date"
                  className="input h-8 text-xs"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Até</label>
                <input
                  type="date"
                  className="input h-8 text-xs"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => applyQuery({ preset: "custom", from, to })}
              >
                Aplicar datas
              </Button>
            </>
          )}

          <div>
            <label className="label">Conta Meta</label>
            <select
              className="input h-8 w-auto text-xs"
              value={conta}
              onChange={(e) => {
                setConta(e.target.value);
                applyQuery({ conta: e.target.value });
              }}
            >
              <option value="all">Todas do dashboard ({accounts.length})</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center gap-1">
              <label className="label">Visão de atribuição</label>
              <MetricHelpButton metricKey="attribution_views" label="3 visões" />
            </div>
            <select
              className="input h-8 w-auto text-xs"
              value={view}
              onChange={(e) => {
                const next = e.target.value as AttributionViewMode;
                setView(next);
                applyQuery({ view: next });
              }}
            >
              <option value="exact_utm">(A) UTM Exata (utm / sck / xcod)</option>
              <option value="fallback_commercial">(B) Fallback Comercial Total</option>
              <option value="meta_pixel">(C) Pixel da Meta</option>
            </select>
          </div>
        </div>

        {syncMsg && (
          <p className="mt-3 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-fg">
            {syncMsg}
          </p>
        )}
      </Card>

      {/* Banner Saúde de Integração Dual-Channel (API Hotmart vs Webhook vs Migração 008) */}
      {(hotmartApiError || !migration008Applied || report.hotmartHealth.webhook.status === "missing") && (
        <div className="space-y-2">
          {(hotmartApiError || report.hotmartHealth.webhook.status === "missing") && (
            <div
              className={cn(
                "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs",
                hotmartWebhookHealthy && hotmartApiError
                  ? "border-chart-amber/35 bg-chart-amber/10"
                  : "border-negative/35 bg-negative/10",
              )}
            >
              <div className="space-y-1">
                <div
                  className={cn(
                    "flex flex-wrap items-center gap-2 font-semibold",
                    hotmartWebhookHealthy && hotmartApiError
                      ? "text-chart-amber"
                      : "text-negative",
                  )}
                >
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>
                    {hotmartWebhookHealthy && hotmartApiError
                      ? "Webhook Hotmart ativo · API opcional de histórico retornou 401"
                      : "Saúde da Integração Hotmart"}
                  </span>
                  <Badge tone={hotmartApiError ? "negative" : "positive"}>
                    API Hotmart: {hotmartApiError ? "Erro 401" : report.hotmartHealth.api.status}
                  </Badge>
                  <Badge
                    tone={hotmartWebhookHealthy ? "positive" : "warning"}
                  >
                    Webhook: {report.hotmartHealth.webhook.status}
                  </Badge>
                </div>
                <p className="text-fg/90">{report.hotmartHealth.api.message}</p>
                <p className="text-muted">
                  {hotmartWebhookHealthy && hotmartApiError
                    ? "Seu Webhook e os testes da página já estão funcionando em tempo real; este aviso afeta apenas a busca automática de histórico via API REST."
                    : report.hotmartHealth.webhook.message}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {activeHotmartWebhook ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={openHotmartModal}
                  >
                    <Plug /> Corrigir API Hotmart
                  </Button>
                ) : (
                  <Link
                    href="/integracoes?step=4"
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                  >
                    <Plug /> Corrigir integração
                  </Link>
                )}
                <Button size="sm" onClick={syncNow} disabled={syncing}>
                  <RefreshCw className={syncing ? "animate-spin" : ""} /> Sincronizar novamente
                </Button>
              </div>
            </div>
          )}

          {!migration008Applied && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-chart-amber/35 bg-chart-amber/10 px-4 py-2.5 text-xs text-fg">
              <div className="flex items-center gap-2">
                <Database className="size-4 shrink-0 text-chart-amber" />
                <span>
                  Algumas colunas/tabelas da migração{" "}
                  <code className="font-mono text-chart-amber">
                    supabase/migrations/008_diagnostico_module.sql
                  </code>{" "}
                  ainda não foram aplicadas no Supabase. O Diagnóstico continua rodando normalmente em modo compatibilidade.
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PRIMEIRA DOBRA: 1 Gargalo Prioritário + até 3 Ações + Confiabilidade */}
      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="border-primary/30 bg-gradient-to-br from-surface to-elevated/40 p-5 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                <Sparkles className="size-3.5" /> Gargalo Prioritário ({report.priorityFinding.scopeName})
              </span>
              <h2 className="mt-1 text-base font-bold text-fg">
                {report.priorityFinding.title}
              </h2>
            </div>
            <MetricHelpButton metricKey="rules_af" label="Como decidimos?" />
          </div>

          <p className="mt-2 text-xs leading-relaxed text-fg/90">
            {report.priorityFinding.summary}
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-app/60 p-3 text-xs">
              <p className="font-semibold text-fg">Por que aconteceu</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-muted">
                {report.priorityFinding.whyItHappened.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-positive/30 bg-positive/5 p-3 text-xs">
              <p className="font-semibold text-positive">O que fazer agora</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-fg/90">
                {report.priorityFinding.actionPlan.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          </div>
        </Card>

        {/* Até 3 ações secundárias + Resumo de Fontes */}
        <Card className="p-5 xl:col-span-5">
          <div className="flex items-center justify-between border-b border-line pb-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
              Ações Prioritárias & Fontes de Dados
            </h3>
            <span className="inline-flex items-center gap-1 text-[11px] text-positive">
              <ShieldCheck className="size-3.5" /> Modo Somente Leitura
            </span>
          </div>

          <div className="mt-3 space-y-2.5 text-xs">
            {report.secondaryActions.length > 0 ? (
              report.secondaryActions.slice(0, 3).map((act) => (
                <div
                  key={act.id}
                  className="rounded-lg border border-line bg-elevated/35 px-3 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-fg">{act.scopeName}</span>
                    <Badge tone={act.ruleCode === "B" || act.ruleCode === "E" ? "negative" : "warning"}>
                      Regra {act.ruleCode}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-muted">{act.summary}</p>
                </div>
              ))
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-positive/25 bg-positive/5 p-3 text-positive">
                <CheckCircle2 className="size-4 shrink-0" />
                <span>Nenhum segundo alerta crítico na árvore atual.</span>
              </div>
            )}

            <div className="space-y-1 border-t border-line/70 pt-2.5 text-[11px] text-muted">
              {report.dataQuality.trustReasons.map((r, i) => (
                <p key={i}>• {r}</p>
              ))}
              {report.dataQuality.historicalGapWarning && (
                <p className="text-chart-amber">• {report.dataQuality.historicalGapWarning}</p>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Faixa de KPIs Econômicos & Comparativo das 3 Visões */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <Card className="p-4">
          <p className="text-[11px] text-muted">Investimento Mídia</p>
          <p className="metric mt-1 text-lg font-bold text-fg">
            {formatCurrency(report.summary.spend)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {report.economics.mediaCostMultiplierF > 1
              ? `Custo efetivo (F=${report.economics.mediaCostMultiplierF}x): ${formatCurrency(report.economics.totalEffectiveMediaCost)}`
              : "Mídia pura (F=1)"}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-[11px] text-muted">
            Receita Líquida ({report.attributionView === "fallback_commercial" ? "Comercial" : report.attributionView === "meta_pixel" ? "Pixel Meta" : "UTM Exata"})
          </p>
          <p className="metric mt-1 text-lg font-bold text-positive">
            {formatCurrency(activeRevenue)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            UTM: {formatCurrency(report.summary.exactNetRevenue)} · Com.:{" "}
            {formatCurrency(report.summary.commercialNetRevenue)}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-[11px] text-muted">Checkouts Aprovados</p>
          <p className="metric mt-1 text-lg font-bold text-fg">
            {activeApproved}
          </p>
          <p className="mt-0.5 text-[11px] text-chart-amber">
            {report.summary.commercialPendingPixCount > 0
              ? `Sep. Pix pendente: ${report.summary.commercialPendingPixCount} (${formatCurrency(report.summary.commercialPendingPixValue)})`
              : `${report.summary.exactBumpCheckouts} c/ order bump`}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-muted">CPA Real vs Alvo</p>
            <MetricHelpButton metricKey="cpa_target" label="?" />
          </div>
          <p className="metric mt-1 text-lg font-bold text-fg">
            {activeCpa !== null ? formatCurrency(activeCpa) : "—"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Alvo:{" "}
            {report.economics.cpaTarget !== null
              ? formatCurrency(report.economics.cpaTarget)
              : "Configure L"}{" "}
            · BE:{" "}
            {report.economics.cpaBreakEven !== null
              ? formatCurrency(report.economics.cpaBreakEven)
              : "—"}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-muted">ROAS Líquido</p>
            <MetricHelpButton metricKey="roas" label="?" />
          </div>
          <p className="metric mt-1 text-lg font-bold text-fg">
            {activeRoas !== null ? formatRoas(activeRoas) : "—"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Pixel Meta: {report.summary.metaPurchases ?? "—"} compra(s)
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-muted">Resultado Contribuição</p>
            <MetricHelpButton metricKey="contribution_margin" label="?" />
          </div>
          <p
            className={cn(
              "metric mt-1 text-lg font-bold",
              report.economics.contributionResult === null
                ? "text-fg"
                : report.economics.contributionResult >= 0
                  ? "text-positive"
                  : "text-negative",
            )}
          >
            {report.economics.contributionResult !== null
              ? formatCurrency(report.economics.contributionResult)
              : "—"}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {report.economics.realizedMarginPct !== null
              ? `Margem: ${formatPercent(report.economics.realizedMarginPct)}`
              : "Sem receita"}
            {report.economics.isPartialCostMode && " · Custo parcial"}
          </p>
        </Card>
      </div>

      {/* Sub-abas */}
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
        <button
          type="button"
          onClick={() => setTab("visao_geral")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
            tab === "visao_geral"
              ? "bg-primary text-white"
              : "text-muted hover:bg-elevated hover:text-fg",
          )}
        >
          <Layers className="size-3.5" /> Visão Geral & 11 Etapas
        </button>
        <button
          type="button"
          onClick={() => setTab("campanhas")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
            tab === "campanhas"
              ? "bg-primary text-white"
              : "text-muted hover:bg-elevated hover:text-fg",
          )}
        >
          <SlidersHorizontal className="size-3.5" /> Campanhas & Criativos ({report.hierarchy.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("testes")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
            tab === "testes"
              ? "bg-primary text-white"
              : "text-muted hover:bg-elevated hover:text-fg",
          )}
        >
          <FlaskConical className="size-3.5" /> Testes, Metas & Limites
        </button>
        <button
          type="button"
          onClick={() => setTab("aprender")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
            tab === "aprender"
              ? "bg-primary text-white"
              : "text-muted hover:bg-elevated hover:text-fg",
          )}
        >
          <BookOpen className="size-3.5" /> Aprender Métricas & Hipóteses
        </button>
      </div>

      {tab === "visao_geral" && (
        <div className="space-y-5">
          <DiagnosticoFunnelAndDaily
            funnel={report.funnel}
            dailySeries={report.dailySeries}
            attributionView={report.attributionView}
            showAdvanced={showAdvanced}
          />

          <DiagnosticoStagesGrid
            stages={report.stages}
            telemetryTokenId={telemetryTokenId}
            telemetrySummary={report.telemetrySummary}
          />

          {report.unattributedCheckouts.length > 0 && (
            <Card className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-fg">
                    Vendas sem UTM Exata neste período ({report.unattributedCheckouts.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-muted">
                    Contabilizadas apenas na Visão (B) Fallback Comercial Total, mantendo a Visão (A) UTM Exata limpa.
                  </p>
                </div>
                {view !== "fallback_commercial" && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setView("fallback_commercial");
                      applyQuery({ view: "fallback_commercial" });
                    }}
                  >
                    Alternar para Visão Comercial <ArrowRight />
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "campanhas" && (
        <DiagnosticoHierarchy hierarchy={report.hierarchy} showAdvanced={showAdvanced} />
      )}

      {tab === "testes" && (
        <DiagnosticoTestsAndLimitsTab
          dashboardId={report.dashboardId}
          initialProfile={report.profile}
          experiments={experiments}
          migration008Applied={migration008Applied}
        />
      )}

      {tab === "aprender" && <DiagnosticoLearnTab hypotheses={report.hypotheses} />}

      {/* Modal inline: Corrigir credenciais da API Hotmart ou ativar modo somente Webhook */}
      {hotmartModalOpen && activeHotmartWebhook && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setHotmartModalOpen(false)}
        >
          <div
            className="card w-full max-w-lg animate-pop-in overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="text-base font-semibold text-fg">
                  Ajustar API Hotmart ({activeHotmartWebhook.name})
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  A URL do seu Webhook e os testes em tempo real não serão alterados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHotmartModalOpen(false)}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="rounded-lg border border-positive/30 bg-positive/10 p-3 leading-relaxed text-fg">
                <strong className="text-positive">Webhook vs API Hotmart:</strong>{" "}
                o teste em <em>Integrações → Testes</em> valida o <strong>Webhook</strong> em tempo real (que já está OK). O erro 401 ocorre apenas na <strong>API de Histórico</strong> (opcional). Para ativá-la, use as credenciais de <strong>Produção</strong> em{" "}
                <em>Hotmart → Ferramentas → Credenciais Hotmart → Criar credencial → API Hotmart</em>.
              </div>

              <div>
                <label className="label">Client ID (API Hotmart de Produção)</label>
                <input
                  className="input"
                  value={hotmartClientId}
                  onChange={(e) => setHotmartClientId(e.target.value)}
                  placeholder="Cole o Client ID (ou use o campo Token Basic abaixo)"
                />
              </div>

              <div>
                <label className="label">Client Secret</label>
                <input
                  type="password"
                  className="input"
                  value={hotmartClientSecret}
                  onChange={(e) => setHotmartClientSecret(e.target.value)}
                  placeholder="Cole o Client Secret de Produção"
                />
              </div>

              <div>
                <label className="label">
                  Token Basic completo (opcional — se preferir, cole só o Basic gerado na Hotmart)
                </label>
                <input
                  type="password"
                  className="input"
                  value={hotmartBasicToken}
                  onChange={(e) => setHotmartBasicToken(e.target.value)}
                  placeholder="Ex.: Basic MTIzNDU2..."
                />
              </div>

              {hotmartModalError && (
                <p className="rounded-lg border border-negative/35 bg-negative/10 px-3 py-2 text-negative">
                  {hotmartModalError}
                </p>
              )}

              {hotmartModalSuccess && (
                <p className="rounded-lg border border-positive/35 bg-positive/10 px-3 py-2 text-positive">
                  {hotmartModalSuccess}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={hotmartSaving}
                  onClick={() => saveHotmartApiFix("clear")}
                >
                  Usar apenas Webhook (desativar API)
                </Button>

                <div className="flex items-center gap-2">
                  <Link
                    href="/integracoes?step=4"
                    className="px-2 py-1 text-[11px] font-medium text-muted underline hover:text-fg"
                  >
                    Abrir Integrações
                  </Link>
                  <Button
                    size="sm"
                    disabled={hotmartSaving}
                    onClick={() => saveHotmartApiFix("verify")}
                  >
                    {hotmartSaving ? "Validando…" : "Testar e salvar API"}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

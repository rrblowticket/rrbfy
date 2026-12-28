"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  FlaskConical,
  HelpCircle,
  History,
  Layers,
  Plug,
  RefreshCw,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { DiagnosticoPayload } from "@/lib/data/diagnostico";
import { roundHalfUp } from "@/lib/diagnostico/math";
import type {
  AdStatusFilter,
  AttributionViewMode,
  DiagnosticoMainTab,
  PeriodPreset,
} from "@/lib/diagnostico/types";
import type { CreativeDiagnosticRow } from "@/lib/diagnostico/v2";
import { cn, formatInteger } from "@/lib/utils";
import { DiagnosticoCreativesChart } from "./diagnostico-creatives-chart";
import { DiagnosticoCreativeDrawer } from "./diagnostico-creative-drawer";
import { DiagnosticoCreativesTable } from "./diagnostico-creatives-table";
import { DiagnosticoFunnelAndDaily } from "./diagnostico-funnel-daily";
import { DiagnosticoHierarchy } from "./diagnostico-hierarchy";
import { DiagnosticoHistoryTab } from "./diagnostico-history-tab";
import { DiagnosticoLearnTab } from "./diagnostico-learn-and-tests";
import { DiagnosticoRoundsModal } from "./diagnostico-rounds-modal";
import { DiagnosticoIntelligence } from "./diagnostico-intelligence";
import { DiagnosticoStagesGrid } from "./diagnostico-stages";

const PERIOD_SHORTCUTS: { value: PeriodPreset; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "yesterday", label: "Ontem" },
  { value: "last_3_delivery_days", label: "Últimos 3d entrega" },
  { value: "last_7_delivery_days", label: "Últimos 7d entrega" },
  { value: "since_test_start", label: "Início do teste" },
  { value: "custom", label: "Personalizado" },
];

const CONFIDENCE_TONE: Record<"baixa" | "media" | "alta", "lilac" | "warning" | "positive"> = {
  baixa: "lilac",
  media: "warning",
  alta: "positive",
};

function fmtBrl2(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtSyncTime(iso: string | null): string {
  if (!iso) return "Aguardando sincronização";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Recente";
  return d.toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DiagnosticoView({ data }: { data: DiagnosticoPayload }) {
  const router = useRouter();
  const { dashboards, current, selectDashboard } = useDashboards();
  const {
    report,
    filters,
    accounts,
    experiments,
    testRounds,
    filterOptions,
    lastActivePeriodRange,
    timezone,
    migration009Applied,
    telemetryTokenId,
    activeHotmartWebhook,
  } = data;

  const { v2 } = report;
  const { fiveKpis, verdict, utmCoverage, activeRoundLedger } = v2;

  const [isPending, startTransition] = useTransition();
  const filterSeqRef = useRef(0);

  // Optimistic filter override scoped strictly to current server filters object identity (race-safe)
  const [localOverride, setLocalOverride] = useState<{
    base: DiagnosticoPayload["filters"];
    patch: Partial<DiagnosticoPayload["filters"]>;
  }>({ base: filters, patch: {} });

  const effectiveFilters =
    localOverride.base === filters
      ? { ...filters, ...localOverride.patch }
      : filters;

  const {
    tab,
    preset,
    from,
    to,
    conta,
    campanha,
    conjunto,
    anuncio,
    status,
    view,
    rodada,
    plataforma,
    posicionamento,
  } = effectiveFilters;

  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [selectedCreativeKey, setSelectedCreativeKey] = useState<string | null>(null);
  const drawerTriggerRef = useRef<HTMLElement | null>(null);

  const [limitsModalOpen, setLimitsModalOpen] = useState(false);
  const [limitsInitialTab, setLimitsInitialTab] = useState<"meta" | "rodadas">("meta");

  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [groupByMaterial, setGroupByMaterial] = useState(false);

  const [hotmartModalOpen, setHotmartModalOpen] = useState(false);
  const [hotmartClientId, setHotmartClientId] = useState(
    activeHotmartWebhook?.clientId ?? "",
  );
  const [hotmartClientSecret, setHotmartClientSecret] = useState("");
  const [hotmartBasicToken, setHotmartBasicToken] = useState("");
  const [hotmartSaving, setHotmartSaving] = useState(false);
  const [hotmartModalError, setHotmartModalError] = useState<string | null>(null);
  const [hotmartModalSuccess, setHotmartModalSuccess] = useState<string | null>(null);

  function setDraftFilterPatch(patch: Partial<DiagnosticoPayload["filters"]>) {
    setLocalOverride((prev) => ({
      base: filters,
      patch: prev.base === filters ? { ...prev.patch, ...patch } : patch,
    }));
  }

  function applyQuery(
    next: Partial<{
      tab: DiagnosticoMainTab;
      preset: PeriodPreset;
      from: string;
      to: string;
      conta: string;
      campanha: string;
      conjunto: string;
      anuncio: string;
      status: AdStatusFilter;
      view: AttributionViewMode;
      rodada: string;
      plataforma: string;
      posicionamento: string;
    }>,
  ) {
    filterSeqRef.current += 1;
    const merged = {
      tab: next.tab ?? tab,
      preset: next.preset ?? preset,
      from: next.from ?? from,
      to: next.to ?? to,
      conta: next.conta ?? conta,
      campanha: next.campanha ?? campanha,
      conjunto: next.conjunto ?? conjunto,
      anuncio: next.anuncio ?? anuncio,
      status: next.status ?? status,
      view: next.view ?? view,
      rodada: next.rodada ?? rodada,
      plataforma: next.plataforma ?? plataforma,
      posicionamento: next.posicionamento ?? posicionamento,
    };

    setLocalOverride((prev) => ({
      base: filters,
      patch: prev.base === filters ? { ...prev.patch, ...next } : next,
    }));

    // Persist preference per user & dashboard safely without blocking
    try {
      const dashKey = report.dashboardId ?? "default";
      localStorage.setItem(
        `rrbfy:diagnostico:prefs:${dashKey}`,
        JSON.stringify({
          preset: merged.preset,
          status: merged.status,
          view: merged.view,
          rodada: merged.rodada,
        }),
      );
      void fetch("/api/diagnostico/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_preferences",
          dashboardId: report.dashboardId,
          preferences: {
            preset: merged.preset,
            status: merged.status,
            view: merged.view,
            rodada: merged.rodada,
          },
        }),
      }).catch(() => null);
    } catch {
      /* ignore localStorage failures */
    }

    const params = new URLSearchParams();
    params.set("tab", merged.tab);
    params.set("preset", merged.preset);
    if (merged.preset === "custom") {
      params.set("from", merged.from);
      params.set("to", merged.to);
    }
    if (merged.conta !== "all") params.set("conta", merged.conta);
    if (merged.campanha !== "all") params.set("campanha", merged.campanha);
    if (merged.conjunto !== "all") params.set("conjunto", merged.conjunto);
    if (merged.anuncio !== "all") params.set("anuncio", merged.anuncio);
    if (merged.status !== "active") params.set("status", merged.status);
    if (merged.view !== "exact_utm") params.set("view", merged.view);
    if (merged.rodada && merged.rodada !== "auto") params.set("rodada", merged.rodada);
    if (merged.plataforma !== "all") params.set("plataforma", merged.plataforma);
    if (merged.posicionamento !== "all") params.set("posicionamento", merged.posicionamento);

    startTransition(() => {
      router.push(`/diagnostico?${params.toString()}`);
    });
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
      syncedRows?: number;
      hotmartSynced?: number;
      hotmartError?: string | null;
    };
    if (json.hotmartError) {
      setSyncMsg(
        `Meta Ads sincronizado (${json.syncedRows ?? 0} linhas). Na API de histórico Hotmart: ${json.hotmartError}`,
      );
    } else {
      setSyncMsg(
        `Sincronizado: ${json.syncedRows ?? 0} linhas Meta Ads · ${json.hotmartSynced ?? 0} pedidos Hotmart.`,
      );
    }
    router.refresh();
  }

  const wasDrawerOpenRef = useRef(false);
  useEffect(() => {
    if (selectedCreativeKey) {
      wasDrawerOpenRef.current = true;
    } else if (wasDrawerOpenRef.current) {
      wasDrawerOpenRef.current = false;
      drawerTriggerRef.current?.focus({ preventScroll: true });
    }
  }, [selectedCreativeKey]);

  function openCreativeDrawer(creative: CreativeDiagnosticRow, triggerEl: HTMLElement | null) {
    drawerTriggerRef.current = triggerEl;
    setSelectedCreativeKey(creative.compositeKey);
  }

  function closeCreativeDrawer() {
    setSelectedCreativeKey(null);
  }

  function handleVerdictPrimaryAction() {
    const t = verdict.primaryActionTarget;
    if (t.type === "open_ad" && t.adCompositeKey) {
      const target = v2.creatives.find((c) => c.compositeKey === t.adCompositeKey);
      if (target) openCreativeDrawer(target, null);
    } else if (t.type === "open_limits") {
      setLimitsInitialTab("meta");
      setLimitsModalOpen(true);
    } else if (t.type === "open_rounds") {
      setLimitsInitialTab("rodadas");
      setLimitsModalOpen(true);
    } else if (t.type === "include_paused") {
      applyQuery({ status: "all_non_archived" });
    } else if (t.type === "open_hotmart") {
      if (activeHotmartWebhook) {
        openHotmartModal();
      } else {
        router.push("/integracoes?step=4");
      }
    }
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
        "Modo somente Webhook ativado. Seu Webhook em tempo real continua ativo.",
      );
      setTimeout(() => {
        setHotmartModalOpen(false);
        router.refresh();
      }, 900);
      return;
    }

    setHotmartModalSuccess("API oficial da Hotmart validada com sucesso! Atualizando…");
    await fetch("/api/hotmart/sync", { method: "POST" }).catch(() => null);
    setTimeout(() => {
      setHotmartModalOpen(false);
      router.refresh();
    }, 900);
  }

  function exportCreativesCsv() {
    const header = [
      "Criativo",
      "Campanha",
      "Conta",
      "Status",
      "Gasto (BRL)",
      "Impressoes",
      "CPM (BRL)",
      "Cliques link",
      "CTR (%)",
      "CPC (BRL)",
      "Visitas",
      "Compras informadas",
      "Situacao",
    ];
    const rows = v2.creatives.map((c) => [
      c.adName,
      c.campaignName,
      c.adAccountName,
      c.effectiveStatus,
      c.spend.toFixed(2),
      String(c.impressions),
      c.cpm !== null ? c.cpm.toFixed(2) : "",
      String(c.linkClicks),
      c.ctrLink !== null ? c.ctrLink.toFixed(2) : "",
      c.cpcLink !== null ? c.cpcLink.toFixed(2) : "",
      String(c.visits),
      c.reportedPurchases !== null ? String(c.reportedPurchases) : "",
      c.decision.situation,
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(";"))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `diagnostico-criativos-${report.since}-a-${report.until}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Optional material grouping strictly inside Tab Avançado
  const materialGroups = useMemo(() => {
    if (!groupByMaterial) return [];
    const map = new Map<
      string,
      {
        name: string;
        count: number;
        spend: number;
        impressions: number;
        linkClicks: number;
        visits: number;
        purchases: number | null;
      }
    >();
    for (const c of v2.creatives) {
      const k = c.adName.trim().toLowerCase();
      const cur = map.get(k) ?? {
        name: c.adName,
        count: 0,
        spend: 0,
        impressions: 0,
        linkClicks: 0,
        visits: 0,
        purchases: c.reportedPurchases !== null ? 0 : null,
      };
      cur.count += 1;
      cur.spend = roundHalfUp(cur.spend + c.spend, 2);
      cur.impressions += c.impressions;
      cur.linkClicks += c.linkClicks;
      cur.visits += c.visits;
      if (cur.purchases !== null && c.reportedPurchases !== null) {
        cur.purchases += c.reportedPurchases;
      } else if (c.reportedPurchases === null) {
        cur.purchases = null;
      }
      map.set(k, cur);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      cpm: g.impressions > 0 ? roundHalfUp((g.spend * 1000) / g.impressions, 2) : null,
      ctr: g.impressions > 0 ? roundHalfUp((g.linkClicks / g.impressions) * 100, 2) : null,
      cpc: g.linkClicks > 0 ? roundHalfUp(g.spend / g.linkClicks, 2) : null,
    }));
  }, [groupByMaterial, v2.creatives]);

  const activeCreative = selectedCreativeKey
    ? (v2.creatives.find((c) => c.compositeKey === selectedCreativeKey) ?? null)
    : null;

  const filteredAdsets = useMemo(
    () =>
      campanha === "all"
        ? filterOptions.adsets
        : filterOptions.adsets.filter((a) => a.campaignId === campanha),
    [filterOptions.adsets, campanha],
  );

  const filteredAds = useMemo(() => {
    return filterOptions.ads.filter((a) => {
      if (campanha !== "all" && a.campaignId !== campanha) return false;
      if (conjunto !== "all" && a.adsetId !== conjunto) return false;
      return true;
    });
  }, [filterOptions.ads, campanha, conjunto]);

  const hotmartApiError = report.hotmartHealth.api.status === "auth_error";
  const hotmartWebhookHealthy = report.hotmartHealth.webhook.status === "healthy";
  const commercialBroken = !hotmartWebhookHealthy && hotmartApiError;
  const commercialHealthy =
    !commercialBroken &&
    (fiveKpis.attributedSales !== null || report.hotmartHealth.api.status === "connected");
  const isPartialDay = filters.to >= new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-3">
      {/* Compact Header & 3-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-base font-bold text-fg">Diagnóstico por Criativo</h1>
          <nav
            aria-label="Seções do diagnóstico"
            className="inline-flex rounded-lg border border-line bg-surface p-0.5"
          >
            {(
              [
                { id: "diagnostico", label: "Diagnóstico", icon: Activity },
                { id: "historico", label: "Histórico", icon: History },
                { id: "avancado", label: "Avançado", icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => applyQuery({ tab: id })}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors",
                  tab === id
                    ? "bg-primary text-white"
                    : "text-muted hover:bg-elevated hover:text-fg",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </nav>
          {isPending && (
            <span className="text-[11px] text-primary">Atualizando recorte…</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setLimitsInitialTab("meta");
              setLimitsModalOpen(true);
            }}
          >
            <FlaskConical className="size-3.5" /> {campanha !== "all" ? "Configurar oferta" : "Testes e limites"}
          </Button>
          {hotmartApiError && activeHotmartWebhook && (
            <Button variant="danger" size="sm" onClick={openHotmartModal}>
              <Plug className="size-3.5" /> Corrigir Hotmart
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={syncNow} disabled={syncing}>
            <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} />
            {syncing ? "Sincronizando…" : "Sincronizar agora"}
          </Button>
        </div>
      </div>

      {syncMsg && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-fg">
          <span>{syncMsg}</span>
          <button type="button" onClick={() => setSyncMsg(null)} aria-label="Fechar aviso">
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* A. COMPACT FILTERS + RESOLVED SCOPE STRIP */}
      <Card className="p-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Produto */}
          {dashboards.length > 1 ? (
            <select
              aria-label="Filtrar por produto"
              className="select h-8 w-auto min-w-[130px] text-xs"
              value={current?.id ?? report.dashboardId ?? ""}
              onChange={(e) => {
                if (e.target.value) selectDashboard(e.target.value);
              }}
            >
              {dashboards.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : (
            <span className="inline-flex h-8 items-center rounded-lg border border-line bg-elevated/40 px-2.5 text-xs font-medium text-fg">
              {report.dashboardName}
            </span>
          )}

          {/* Conta Meta */}
          <select
            aria-label="Filtrar por conta Meta"
            className="select h-8 w-auto min-w-[130px] max-w-[190px] text-xs"
            value={conta}
            onChange={(e) =>
              applyQuery({ conta: e.target.value, campanha: "all", conjunto: "all", anuncio: "all" })
            }
          >
            <option value="all">Todas as contas ({accounts.length})</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          {/* Campanha */}
          <select
            aria-label="Filtrar por campanha"
            className="select h-8 w-auto min-w-[140px] max-w-[200px] text-xs"
            value={campanha}
            onChange={(e) =>
              applyQuery({ campanha: e.target.value, conjunto: "all", anuncio: "all" })
            }
          >
            <option value="all">Todas campanhas</option>
            {filterOptions.campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Período */}
          <select
            aria-label="Selecionar período"
            className="select h-8 w-auto text-xs"
            value={preset}
            onChange={(e) => applyQuery({ preset: e.target.value as PeriodPreset })}
          >
            {PERIOD_SHORTCUTS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>

          {/* Status */}
          <select
            aria-label="Filtrar por status do anúncio"
            className="select h-8 w-auto text-xs"
            value={status}
            onChange={(e) => applyQuery({ status: e.target.value as AdStatusFilter })}
          >
            <option value="active">Somente ativos</option>
            <option value="all_non_archived">Ativos + pausados</option>
            <option value="paused">Somente pausados</option>
            <option value="with_archived">Incluir arquivados</option>
          </select>

          {/* Rodada de teste (when tests exist) */}
          {testRounds.length > 0 && (
            <select
              aria-label="Filtrar por rodada de teste"
              className="select h-8 w-auto max-w-[180px] text-xs"
              value={rodada}
              onChange={(e) => applyQuery({ rodada: e.target.value })}
            >
              <option value="none">Sem rodada (livre)</option>
              {testRounds.map((r) => (
                <option key={r.id} value={r.id}>
                  Rodada: {r.name}
                </option>
              ))}
            </select>
          )}

          {/* Mais filtros */}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMoreFiltersOpen((o) => !o)}
          >
            <SlidersHorizontal className="size-3.5" /> Mais filtros
          </Button>
        </div>

        {/* Custom date inputs when Personalizado */}
        {preset === "custom" && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line/70 pt-2">
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span>De</span>
              <input
                type="date"
                className="input h-8 w-auto text-xs"
                value={from}
                onChange={(e) => setDraftFilterPatch({ from: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted">
              <span>Até</span>
              <input
                type="date"
                className="input h-8 w-auto text-xs"
                value={to}
                onChange={(e) => setDraftFilterPatch({ to: e.target.value })}
              />
            </label>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => applyQuery({ preset: "custom", from, to })}
            >
              Aplicar datas
            </Button>
          </div>
        )}

        {/* Secondary collapsible filters */}
        {moreFiltersOpen && (
          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line/70 pt-2">
            <select
              aria-label="Filtrar por conjunto"
              className="select h-8 w-auto max-w-[180px] text-xs"
              value={conjunto}
              onChange={(e) => applyQuery({ conjunto: e.target.value, anuncio: "all" })}
            >
              <option value="all">Todos conjuntos</option>
              {filteredAdsets.map((as) => (
                <option key={as.id} value={as.id}>
                  {as.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar por anúncio específico"
              className="select h-8 w-auto max-w-[200px] text-xs"
              value={anuncio}
              onChange={(e) => applyQuery({ anuncio: e.target.value })}
            >
              <option value="all">Todos anúncios</option>
              {filteredAds.map((ad) => (
                <option key={ad.compositeKey} value={ad.compositeKey}>
                  {ad.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Fonte de compras informadas"
              className="select h-8 w-auto text-xs"
              value={view}
              onChange={(e) => applyQuery({ view: e.target.value as AttributionViewMode })}
            >
              <option value="exact_utm">Vendas: Somente vinculadas (UTM/sck/xcod)</option>
              <option value="fallback_commercial">Vendas: Produto inteiro (Hotmart)</option>
              <option value="meta_pixel">Vendas: Informadas pelo Meta Pixel</option>
            </select>

            <select
              aria-label="Plataforma"
              className="select h-8 w-auto text-xs"
              value={plataforma}
              onChange={(e) => applyQuery({ plataforma: e.target.value })}
            >
              <option value="all">Meta Ads (todas plataformas)</option>
              <option value="instagram">Instagram</option>
              <option value="facebook">Facebook</option>
            </select>

            <select
              aria-label="Posicionamento"
              className="select h-8 w-auto text-xs"
              value={posicionamento}
              onChange={(e) => applyQuery({ posicionamento: e.target.value })}
            >
              <option value="all">Todos posicionamentos</option>
              <option value="feed">Feed</option>
              <option value="reels">Reels / Stories</option>
            </select>
          </div>
        )}

        {/* Active selection metadata line */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span>
            <strong className="text-fg">{fiveKpis.scopeDescriptionPtBr}</strong> ·{" "}
            {report.since === report.until
              ? report.since
              : `${report.since} a ${report.until}`}
            {isPartialDay ? " (dia em andamento)" : ""} · Fuso {timezone} · Atualizado{" "}
            {fmtSyncTime(report.dataQuality.metaLastSyncAt)}
          </span>
          {activeRoundLedger?.hiddenPausedNotice && (
            <span className="text-chart-amber">{activeRoundLedger.hiddenPausedNotice}</span>
          )}
        </div>
      </Card>

      {/* TAB 1: DIAGNÓSTICO (strict order: A Filters -> B 5 KPIs -> C Verdict -> D Table -> E Chart) */}
      {tab === "diagnostico" && (
        <div className="space-y-3">
          {/* B. FIVE FINANCIAL KPIs */}
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
            <Card className="p-3">
              <p className="text-[11px] text-muted">Gasto em mídia</p>
              <p className="metric mt-0.5 text-base font-bold text-fg sm:text-lg">
                {fmtBrl2(fiveKpis.mediaSpend)}
              </p>
              <p className="mt-0.5 truncate text-[10px] text-muted">
                {activeRoundLedger
                  ? `Acumulado do teste: ${fmtBrl2(activeRoundLedger.cumulativeSpend)}${
                      activeRoundLedger.totalRemainingBalance !== null
                        ? ` · Saldo ${fmtBrl2(activeRoundLedger.totalRemainingBalance)}`
                        : ""
                    }`
                  : `${v2.totals.adsCount} criativo(s) no recorte`}
              </p>
            </Card>

            <Card className="p-3">
              <p className="text-[11px] text-muted">Vendas atribuídas</p>
              <p className="metric mt-0.5 text-base font-bold text-fg sm:text-lg">
                {fiveKpis.attributedSales !== null
                  ? formatInteger(fiveKpis.attributedSales)
                  : "—"}
              </p>
              <p className="mt-0.5 truncate text-[10px] text-muted">
                {fiveKpis.attributedSalesSourceLabel}
              </p>
            </Card>

            <Card className="p-3">
              <p className="text-[11px] text-muted">Custo por venda (CPA)</p>
              <p className="metric mt-0.5 text-base font-bold text-fg sm:text-lg">
                {fmtBrl2(fiveKpis.cpa)}
              </p>
              {fiveKpis.cpaTarget !== null ? (
                <p className="mt-0.5 text-[10px] text-muted">
                  Meta: <strong className="text-fg">{fmtBrl2(fiveKpis.cpaTarget)}</strong>
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setLimitsInitialTab("meta");
                    setLimitsModalOpen(true);
                  }}
                  className="mt-0.5 text-left text-[10px] font-medium text-[#93B4FB] hover:underline"
                >
                  Definir meta de custo por compra
                </button>
              )}
            </Card>

            <Card className="p-3">
              <p className="text-[11px] text-muted">Receita líquida atribuída</p>
              <p className="metric mt-0.5 text-base font-bold text-fg sm:text-lg">
                {fmtBrl2(fiveKpis.attributedNetRevenue)}
              </p>
              <p className="mt-0.5 truncate text-[10px] text-muted">
                {fiveKpis.attributedNetRevenue === null
                  ? "Receita indisponível sem integração"
                  : "Líquida após taxas da plataforma"}
              </p>
            </Card>

            <Card className="col-span-2 p-3 lg:col-span-1">
              <div className="flex items-center justify-between gap-1">
                <p className="text-[11px] text-muted">Resultado após custos</p>
                {fiveKpis.isPartialCost && (
                  <Badge tone="neutral" className="px-1 py-0 text-[9px]">
                    Parcial
                  </Badge>
                )}
              </div>
              <p
                className={cn(
                  "metric mt-0.5 text-base font-bold sm:text-lg",
                  fiveKpis.resultAfterCosts === null
                    ? "text-muted"
                    : fiveKpis.resultAfterCosts >= 0
                      ? "text-positive"
                      : "text-negative",
                )}
              >
                {fmtBrl2(fiveKpis.resultAfterCosts)}
              </p>
              <p className="mt-0.5 truncate text-[10px] text-chart-amber">
                {fiveKpis.unattributedCaveat
                  ? fiveKpis.unattributedCaveat
                  : fiveKpis.isPartialCost
                    ? "Custos extras não configurados"
                    : "Com base nos custos salvos"}
              </p>
            </Card>
          </div>

          {/* Campaign-wide intelligence uses the full campaign's UTM-attributed period, deliberately independent of creative filters. */}
          <DiagnosticoIntelligence
            key={report.profile.productKey}
            analysis={report.intelligence}
            decision={report.decision}
            campaignName={filterOptions.campaigns.find(c=>c.id===filters.campanha)?.name??null}
            offerName={report.profile.productName}
            scope={`Campanha inteira · ${report.since} a ${report.until} · todos os anúncios com entrega, inclusive pausados e arquivados. Não aplica filtros de conjunto, anúncio, status, plataforma, posicionamento ou rodada.`}
            onConfigure={()=>{setLimitsInitialTab("meta");setLimitsModalOpen(true);}}
          />
          {/* C. SHORT VERDICT + PRIMARY ACTION + WHY + WHAT TO DO NOW */}
          <Card className="p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-semibold text-fg">{verdict.title}</h2>
                  <Badge tone={CONFIDENCE_TONE[verdict.confidence]}>
                    Confiança {verdict.confidence}
                  </Badge>
                  <span className="text-[11px] text-muted">{verdict.confidenceReason}</span>
                </div>
                <p className="text-xs leading-snug text-fg/90">
                  {verdict.sentences[0]} {verdict.sentences[1]}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button variant="primary" size="sm" onClick={handleVerdictPrimaryAction}>
                  {verdict.primaryActionLabel} <ArrowRight className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setWhyOpen((v) => !v)}
                >
                  <HelpCircle className="size-3.5" /> Por quê?
                  {whyOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                </Button>
                {verdict.recommendations.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setActionsOpen((v) => !v)}
                  >
                    O que fazer agora? ({verdict.recommendations.length})
                  </Button>
                )}
              </div>
            </div>

            {whyOpen && (
              <div className="mt-2.5 border-t border-line/70 pt-2.5 text-xs">
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  {verdict.whyDetails.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            {actionsOpen && verdict.recommendations.length > 0 && (
              <div className="mt-2.5 grid gap-2 border-t border-line/70 pt-2.5 md:grid-cols-3">
                {verdict.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex flex-col justify-between rounded-xl border border-line bg-elevated/35 p-3 text-xs"
                  >
                    <div className="space-y-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                        Prioridade {rec.priority}
                      </span>
                      <p className="font-semibold text-fg">{rec.title}</p>
                      <p className="text-[11px] text-muted">
                        <strong>Observado:</strong> {rec.observed}
                      </p>
                      <p className="text-[11px] text-muted">
                        <strong>Referência:</strong> {rec.reference}
                      </p>
                      <p className="text-[11px] text-fg/90">{rec.hypothesis}</p>
                      <p className="text-[11px] text-positive">
                        <strong>Onde mexer:</strong> {rec.whereToChange}
                      </p>
                      <p className="text-[11px] text-muted">
                        <strong>Preservar:</strong> {rec.whatToPreserve}
                      </p>
                      <p className="text-[11px] text-muted">
                        <strong>Reavaliar:</strong> {rec.reevaluationCondition}
                      </p>
                    </div>
                    {rec.targetAdCompositeKey && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-2.5 w-full"
                        onClick={(e) => {
                          const cr = v2.creatives.find(
                            (c) => c.compositeKey === rec.targetAdCompositeKey,
                          );
                          if (cr) openCreativeDrawer(cr, e.currentTarget);
                        }}
                      >
                        Abrir criativo
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          {/* D. PRIMARY TABLE "MEUS CRIATIVOS" */}
          <DiagnosticoCreativesTable
            creatives={v2.creatives}
            totals={v2.totals}
            emptyActiveState={v2.emptyActiveState}
            campaignOnlyRowsCount={v2.campaignOnlyRowsCount}
            cpaTarget={fiveKpis.cpaTarget}
            hasLastActivePeriod={Boolean(lastActivePeriodRange)}
            onSelectCreative={openCreativeDrawer}
            onIncludePaused={() => applyQuery({ status: "all_non_archived" })}
            onIncludeArchived={() => applyQuery({ status: "with_archived" })}
            onGoLastActivePeriod={() => {
              if (lastActivePeriodRange) {
                applyQuery({
                  preset: "custom",
                  from: lastActivePeriodRange.from,
                  to: lastActivePeriodRange.to,
                });
              }
            }}
            onOpenLimits={() => {
              setLimitsInitialTab("meta");
              setLimitsModalOpen(true);
            }}
          />

          {/* E. SINGLE COMPARATIVE BAR CHART */}
          <DiagnosticoCreativesChart
            creatives={v2.creatives}
            references={v2.references}
            cpaTarget={fiveKpis.cpaTarget}
            onSelectCreative={openCreativeDrawer}
          />
        </div>
      )}

      {/* TAB 2: HISTÓRICO */}
      {tab === "historico" && (
        <DiagnosticoHistoryTab
          dailySeries={report.dailySeries}
          periodComparison={v2.periodComparison}
          testRounds={testRounds}
          experiments={experiments}
          dashboardId={report.dashboardId}
          commercialIntegrationHealthy={commercialHealthy}
          onOpenRoundsModal={() => {
            setLimitsInitialTab("rodadas");
            setLimitsModalOpen(true);
          }}
          onSelectRound={(id) => applyQuery({ tab: "diagnostico", rodada: id })}
        />
      )}

      {/* TAB 3: AVANÇADO */}
      {tab === "avancado" && (
        <div className="space-y-4">
          {/* Cobertura UTM vs Cobertura da Integração + Exportação + Agrupamento por Material */}
          <Card className="p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-fg">
                  Cobertura de Atribuição e Fontes
                </h2>
                <p className="text-muted">
                  <strong className="text-fg">Cobertura UTM exata:</strong> {utmCoverage.labelPtBr} •{" "}
                  <strong className="text-fg">Integração comercial:</strong>{" "}
                  {utmCoverage.integrationCoveragePtBr}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {v2.creatives.length > v2.materialGroupsCount && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-elevated/40 px-2.5 py-1.5 text-xs text-fg">
                    <input
                      type="checkbox"
                      checked={groupByMaterial}
                      onChange={(e) => setGroupByMaterial(e.target.checked)}
                    />
                    <span>Agrupar por nome/material (Avançado)</span>
                  </label>
                )}
                <Button variant="secondary" size="sm" onClick={exportCreativesCsv}>
                  <Download className="size-3.5" /> Exportar CSV
                </Button>
              </div>
            </div>

            {groupByMaterial && materialGroups.length > 0 && (
              <div className="mt-3 overflow-x-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-line bg-elevated/50 text-[11px] text-muted">
                    <tr>
                      <th className="px-3 py-2">Material agrupado</th>
                      <th className="px-3 py-2 text-right">Anúncios</th>
                      <th className="px-3 py-2 text-right">Gasto</th>
                      <th className="px-3 py-2 text-right">CPM</th>
                      <th className="px-3 py-2 text-right">CTR link</th>
                      <th className="px-3 py-2 text-right">CPC link</th>
                      <th className="px-3 py-2 text-right">Visitas</th>
                      <th className="px-3 py-2 text-right">Compras</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60">
                    {materialGroups.map((g) => (
                      <tr key={g.name}>
                        <td className="px-3 py-2 font-medium text-fg">{g.name}</td>
                        <td className="metric px-3 py-2 text-right">{g.count}</td>
                        <td className="metric px-3 py-2 text-right">{fmtBrl2(g.spend)}</td>
                        <td className="metric px-3 py-2 text-right">{fmtBrl2(g.cpm)}</td>
                        <td className="metric px-3 py-2 text-right">
                          {g.ctr !== null ? `${g.ctr.toFixed(2)}%` : "—"}
                        </td>
                        <td className="metric px-3 py-2 text-right">{fmtBrl2(g.cpc)}</td>
                        <td className="metric px-3 py-2 text-right">{formatInteger(g.visits)}</td>
                        <td className="metric px-3 py-2 text-right">
                          {g.purchases !== null ? String(g.purchases) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <DiagnosticoFunnelAndDaily
            funnel={report.funnel}
            dailySeries={report.dailySeries}
            attributionView={report.attributionView}
            showAdvanced={true}
          />

          <DiagnosticoStagesGrid
            stages={report.stages}
            telemetryTokenId={telemetryTokenId}
            telemetrySummary={report.telemetrySummary}
          />

          <DiagnosticoHierarchy hierarchy={report.hierarchy} showAdvanced={true} />

          {report.unattributedCheckouts.length > 0 && (
            <Card className="p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-fg">
                    Pedidos sem anúncio identificado ({report.unattributedCheckouts.length})
                  </h3>
                  <p className="mt-0.5 text-muted">
                    Pedidos sem UTM/sck/xcod válidos não são rateados nem somados a anúncios individuais.
                  </p>
                </div>
                {view !== "fallback_commercial" && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => applyQuery({ view: "fallback_commercial" })}
                  >
                    Ver no total do produto <ArrowRight className="size-3.5" />
                  </Button>
                )}
              </div>
            </Card>
          )}

          <DiagnosticoLearnTab hypotheses={report.hypotheses} />
        </div>
      )}

      {/* Individual Creative Slide-over Drawer */}
      <DiagnosticoCreativeDrawer
        creative={activeCreative}
        since={report.since}
        until={report.until}
        hasCpaTarget={fiveKpis.cpaTarget !== null}
        onClose={closeCreativeDrawer}
        onOpenLimits={() => {
          setLimitsInitialTab("meta");
          setLimitsModalOpen(true);
        }}
      />

      {/* Testes e Limites Modal */}
      <DiagnosticoRoundsModal
        open={limitsModalOpen}
        initialTab={limitsInitialTab}
        dashboardId={report.dashboardId}
        dashboardName={report.dashboardName}
        profile={report.profile}
        observed={{ count: report.summary.exactCheckoutsApproved, gross: report.summary.exactCheckoutsApproved > 0 ? report.summary.exactGrossRevenue / report.summary.exactCheckoutsApproved : null, net: report.summary.exactCheckoutsApproved > 0 ? report.summary.exactNetRevenue / report.summary.exactCheckoutsApproved : null }}
        testRounds={testRounds}
        allCandidateAds={v2.allCandidateAds}
        migration009Applied={migration009Applied}
        onClose={() => setLimitsModalOpen(false)}
        onSelectRound={(id) => applyQuery({ rodada: id, preset: "today" })}
      />

      {/* Hotmart API Fix Modal (preserved) */}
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
                aria-label="Fechar modal Hotmart"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="rounded-lg border border-positive/30 bg-positive/10 p-3 leading-relaxed text-fg">
                <strong className="text-positive">Webhook vs API Hotmart:</strong> o teste valida o{" "}
                <strong>Webhook</strong> em tempo real. Para ativar a busca histórica, preencha as
                credenciais de <strong>Produção</strong> da API Hotmart.
              </div>

              <div>
                <label className="label">Client ID (API Hotmart de Produção)</label>
                <input
                  className="input"
                  value={hotmartClientId}
                  onChange={(e) => setHotmartClientId(e.target.value)}
                  placeholder="Cole o Client ID"
                />
              </div>

              <div>
                <label className="label">Client Secret</label>
                <input
                  type="password"
                  className="input"
                  value={hotmartClientSecret}
                  onChange={(e) => setHotmartClientSecret(e.target.value)}
                  placeholder="Cole o Client Secret"
                />
              </div>

              <div>
                <label className="label">Token Basic completo (opcional)</label>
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
                  Usar apenas Webhook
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


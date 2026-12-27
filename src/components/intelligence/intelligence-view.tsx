"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { Badge, Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  computeOfferFinancials,
  createDefaultOfferConfig,
  DEFAULT_BASELINE_PARAMS,
  DEFAULT_METRIC_THRESHOLDS,
  type IntelligenceOfferConfig,
  type MetricClassification,
  type ObservedSalesMetrics,
} from "@/lib/intelligence/calculations";
import {
  METRIC_CATALOG,
  type FunnelStage,
  type MetricDataSource,
} from "@/lib/intelligence/metric-catalog";
import { cn } from "@/lib/utils";

type LinkedProduct = { name: string; platform: string };
type LinkedAccount = {
  id: string;
  name: string;
  externalId: string;
  platform: string;
  status: string;
};

type OfferApiPayload = {
  ok: boolean;
  offers: IntelligenceOfferConfig[];
  products: LinkedProduct[];
  adAccounts: LinkedAccount[];
  observedByProduct: Record<string, ObservedSalesMetrics>;
  observedAll: ObservedSalesMetrics | null;
  migrationPending?: boolean;
  supabaseConfigured?: boolean;
  error?: string;
};

const PLATFORMS = [
  { value: "hotmart", label: "Hotmart" },
  { value: "kiwify", label: "Kiwify" },
  { value: "cakto", label: "Cakto" },
  { value: "kirvano", label: "Kirvano" },
  { value: "mercado_pago", label: "Mercado Pago" },
  { value: "outro", label: "Outro" },
];

const FUNNEL_LABELS: Record<FunnelStage | "all", string> = {
  all: "Todas",
  atracao: "Atração",
  pagina: "Página",
  checkout: "Checkout",
  conversao: "Conversão",
  financeiro: "Financeiro",
  video: "Vídeo",
};

function fmtMoney(amount: number | null | undefined, currency = "BRL"): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "—";
  try {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `R$ ${amount.toFixed(2).replace(".", ",")}`;
  }
}

function fmtMult(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2).replace(".", ",")}x`;
}

function sourceBadge(source: MetricDataSource) {
  if (source === "rrbfy") return { label: "RRBfy", tone: "primary" as const };
  if (source === "meta") return { label: "Meta", tone: "neutral" as const };
  return { label: "Híbrido (Meta + RRBfy)", tone: "lilac" as const };
}

function NumberField({
  label,
  value,
  onChange,
  suffix,
  step = "0.01",
  min = "0",
  help,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
  suffix?: string;
  step?: string;
  min?: string;
  help?: string;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-muted">{label}</span>
      <div className="relative flex items-center">
        <input
          type="number"
          step={step}
          min={min}
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => {
            const n = Number(e.target.value);
            onChange(Number.isFinite(n) ? Math.max(0, n) : 0);
          }}
          className={cn(
            "metric h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary",
            suffix && "pr-9",
          )}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-2.5 text-[11px] font-medium text-muted">
            {suffix}
          </span>
        )}
      </div>
      {help && <span className="block text-[10px] leading-snug text-muted/80">{help}</span>}
    </label>
  );
}

export function IntelligenceView() {
  const { current } = useDashboards();
  const dashboardId = current?.id ?? null;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [migrationPending, setMigrationPending] = useState(false);
  const [offers, setOffers] = useState<IntelligenceOfferConfig[]>([]);
  const [products, setProducts] = useState<LinkedProduct[]>([]);
  const [adAccounts, setAdAccounts] = useState<LinkedAccount[]>([]);
  const [observedByProduct, setObservedByProduct] = useState<
    Record<string, ObservedSalesMetrics>
  >({});
  const [observedAll, setObservedAll] = useState<ObservedSalesMetrics | null>(null);

  const [draft, setDraft] = useState<IntelligenceOfferConfig>(() =>
    createDefaultOfferConfig(),
  );
  const [notice, setNotice] = useState<{
    tone: "ok" | "warn" | "error";
    text: string;
  } | null>(null);

  const [catalogStage, setCatalogStage] = useState<FunnelStage | "all">("all");
  const [catalogSearch, setCatalogSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    const qs = dashboardId ? `?dashboardId=${encodeURIComponent(dashboardId)}` : "";
    fetch(`/api/intelligence/offers${qs}`, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as OfferApiPayload | null;
        if (cancelled) return;
        if (!res.ok || !json?.ok) {
          setNotice({
            tone: "error",
            text: json?.error || "Não foi possível carregar as ofertas deste dashboard.",
          });
          return;
        }
        setMigrationPending(Boolean(json.migrationPending));
        setOffers(json.offers);
        setProducts(json.products);
        setAdAccounts(json.adAccounts);
        setObservedByProduct(json.observedByProduct ?? {});
        setObservedAll(json.observedAll ?? null);

        if (json.offers.length > 0) {
          setDraft(json.offers[0]);
        } else {
          const firstProduct = json.products[0];
          setDraft(
            createDefaultOfferConfig({
              offerName: firstProduct?.name || "Oferta Principal",
              linkedProductName: firstProduct?.name || null,
              salesPlatform: firstProduct?.platform || "hotmart",
            }),
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotice({
            tone: "error",
            text: "Falha de conexão ao carregar configurações de Inteligência.",
          });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dashboardId]);

  const activeObserved = useMemo(() => {
    if (draft.linkedProductName && observedByProduct[draft.linkedProductName]) {
      return observedByProduct[draft.linkedProductName];
    }
    return observedAll;
  }, [draft.linkedProductName, observedByProduct, observedAll]);

  const financials = useMemo(
    () => computeOfferFinancials(draft, activeObserved),
    [draft, activeObserved],
  );

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return METRIC_CATALOG.filter((m) => {
      if (catalogStage !== "all" && m.funnelStage !== catalogStage) return false;
      if (!q) return true;
      return (
        m.acronym.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [catalogStage, catalogSearch]);

  const updateDraft = <K extends keyof IntelligenceOfferConfig>(
    key: K,
    value: IntelligenceOfferConfig[K],
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectOffer = (offerId: string) => {
    setNotice(null);
    const found = offers.find((o) => o.id === offerId);
    if (found) setDraft(found);
  };

  const handleNewOffer = () => {
    setNotice(null);
    setDraft(
      createDefaultOfferConfig({
        offerName: `Nova Oferta ${offers.length + 1}`,
        linkedProductName: null,
      }),
    );
  };

  const handleRestoreDefaults = () => {
    setDraft((prev) => ({
      ...prev,
      baselineParams: { ...DEFAULT_BASELINE_PARAMS },
      thresholds: { ...DEFAULT_METRIC_THRESHOLDS },
    }));
    setNotice({
      tone: "warn",
      text: "Parâmetros de linha de base e faixas restaurados para o padrão Low Ticket. Clique em Salvar oferta para persistir.",
    });
  };

  const handleSave = async () => {
    if (!dashboardId) {
      setNotice({ tone: "error", text: "Selecione um dashboard ativo antes de salvar." });
      return;
    }
    if (!draft.offerName.trim()) {
      setNotice({ tone: "error", text: "Informe um nome para a oferta." });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const isUpdate = Boolean(draft.id);
      const res = await fetch("/api/intelligence/offers", {
        method: isUpdate ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, dashboardId }),
      });
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; offer?: IntelligenceOfferConfig; migrationPending?: boolean; error?: string }
        | null;
      if (!res.ok || !json?.ok || !json.offer) {
        if (json?.migrationPending) setMigrationPending(true);
        setNotice({
          tone: json?.migrationPending ? "warn" : "error",
          text: json?.error || "Não foi possível salvar a oferta.",
        });
        return;
      }
      const saved = json.offer;
      setDraft(saved);
      setOffers((prev) => {
        const exists = prev.some((o) => o.id === saved.id);
        return exists ? prev.map((o) => (o.id === saved.id ? saved : o)) : [saved, ...prev];
      });
      setNotice({
        tone: "ok",
        text: isUpdate
          ? "Configuração da oferta atualizada com sucesso."
          : "Nova oferta salva com sucesso neste dashboard.",
      });
    } catch {
      setNotice({ tone: "error", text: "Falha de conexão ao salvar a oferta." });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!draft.id || !dashboardId || deleting) return;
    setDeleting(true);
    setNotice(null);
    try {
      const qs = new URLSearchParams({ id: draft.id, dashboardId });
      const res = await fetch(`/api/intelligence/offers?${qs.toString()}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !json?.ok) {
        setNotice({ tone: "error", text: json?.error || "Não foi possível excluir a oferta." });
        return;
      }
      const remaining = offers.filter((o) => o.id !== draft.id);
      setOffers(remaining);
      setDraft(remaining[0] ?? createDefaultOfferConfig());
      setNotice({ tone: "ok", text: "Oferta excluída com sucesso." });
    } catch {
      setNotice({ tone: "error", text: "Falha de conexão ao excluir a oferta." });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-xl border border-line bg-surface py-16 text-xs text-muted">
        <Loader2 className="size-4 animate-spin text-primary" />
        Carregando configurações financeiras do dashboard…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {migrationPending && (
        <div className="flex items-start gap-2.5 rounded-xl border border-chart-amber/35 bg-chart-amber/10 px-4 py-3 text-xs text-chart-amber">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">Migration 017 pendente neste ambiente</p>
            <p className="mt-0.5 text-fg/85">
              Você pode usar toda a calculadora ao vivo agora. Para persistir ofertas no banco, aplique{" "}
              <code className="rounded bg-app px-1 py-0.5 font-mono text-[11px]">
                supabase/migrations/017_intelligence_offers.sql
              </code>{" "}
              no ambiente de staging.
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-xl border px-4 py-3 text-xs",
            notice.tone === "ok"
              ? "border-positive/35 bg-positive/10 text-positive-bright"
              : notice.tone === "warn"
                ? "border-chart-amber/35 bg-chart-amber/10 text-chart-amber"
                : "border-negative/35 bg-negative/10 text-negative",
          )}
        >
          {notice.tone === "ok" ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          ) : (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 1. Offer Selector Bar */}
      <Card className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted">Oferta selecionada</span>
              <select
                value={draft.id ?? "__new__"}
                onChange={(e) => {
                  if (e.target.value === "__new__") handleNewOffer();
                  else handleSelectOffer(e.target.value);
                }}
                className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
              >
                {!draft.id && <option value="__new__">+ Nova oferta (não salva)</option>}
                {offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.offerName}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted">Nome da oferta</span>
              <input
                type="text"
                value={draft.offerName}
                onChange={(e) => updateDraft("offerName", e.target.value)}
                placeholder="Ex.: Protocolo 7 Dias"
                className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted">Produto vinculado</span>
              <select
                value={draft.linkedProductName ?? ""}
                onChange={(e) => {
                  const pName = e.target.value || null;
                  const found = products.find((p) => p.name === pName);
                  setDraft((prev) => ({
                    ...prev,
                    linkedProductName: pName,
                    salesPlatform: found?.platform || prev.salesPlatform,
                  }));
                }}
                className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
              >
                <option value="">Todos / Não vinculado</option>
                {products.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name} ({p.platform.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted">Conta de anúncios</span>
              <select
                value={draft.adAccountId ?? ""}
                onChange={(e) => updateDraft("adAccountId", e.target.value || null)}
                className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
              >
                <option value="">Todas as contas do dashboard</option>
                {adAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              onClick={handleNewOffer}
              className="min-h-10 px-3 text-xs"
            >
              <Plus className="size-4" />
              Nova
            </Button>
            {draft.id && (
              <Button
                type="button"
                variant="ghost"
                disabled={deleting}
                onClick={handleDelete}
                className="min-h-10 px-3 text-xs text-negative hover:text-negative"
              >
                <Trash2 className="size-4" />
                Excluir
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={handleRestoreDefaults}
              className="min-h-10 px-3 text-xs"
            >
              <RotateCcw className="size-4" />
              Padrões
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="min-h-10 px-4 text-xs"
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Salvar oferta
            </Button>
          </div>
        </div>
      </Card>

      {/* 2. Live Financial Viability Summary */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Card className="p-3.5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-muted">Receita bruta média</span>
            <Badge tone={financials.ticketSourceUsed === "observed" ? "positive" : "neutral"}>
              {financials.ticketSourceUsed === "observed" ? "Real" : "Manual"}
            </Badge>
          </div>
          <p className="metric mt-1.5 text-lg font-semibold text-fg">
            {fmtMoney(financials.grossAvgTicket, draft.currency)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted">
            Por pedido principal aprovado
          </p>
        </Card>

        <Card className="p-3.5">
          <span className="text-[11px] font-medium text-muted">Líquido antes dos anúncios</span>
          <p
            className={cn(
              "metric mt-1.5 text-lg font-semibold",
              financials.netRevenueBeforeAds > 0 ? "text-positive-bright" : "text-negative",
            )}
          >
            {fmtMoney(financials.netRevenueBeforeAds, draft.currency)}
          </p>
          <p className="mt-0.5 text-[10px] text-muted">
            {financials.deductionsBreakdown.avoidedDoubleDeduction
              ? "Desconto duplicado evitado"
              : "Após taxas, impostos e custos"}
          </p>
        </Card>

        <Card className="p-3.5">
          <span className="text-[11px] font-medium text-muted">CPA equilíbrio / Máx. margem</span>
          <p className="metric mt-1.5 text-lg font-semibold text-fg">
            {fmtMoney(financials.cpaBreakEven, draft.currency)}
          </p>
          <p className="metric mt-0.5 text-[10px] text-muted">
            Margem {draft.desiredMarginPercent}%: {fmtMoney(financials.cpaMaxForMargin, draft.currency)}
          </p>
        </Card>

        <Card className="p-3.5">
          <span className="text-[11px] font-medium text-muted">ROAS equilíbrio / Meta</span>
          <p className="metric mt-1.5 text-lg font-semibold text-fg">
            {fmtMult(financials.roasBreakEven)}
          </p>
          <p className="metric mt-0.5 text-[10px] text-muted">
            Margem {draft.desiredMarginPercent}%: {fmtMult(financials.roasForDesiredMargin)}
          </p>
        </Card>
      </div>

      {financials.viabilityWarnings.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-chart-amber/35 bg-chart-amber/10 px-4 py-3 text-xs text-chart-amber">
          {financials.viabilityWarnings.map((w, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* 3. Financial Config + Baseline Calculator */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal className="size-4 text-primary" />
                Configuração financeira
              </span>
            }
            description="Parâmetros usados para calcular viabilidade real antes dos anúncios."
          />
          <div className="space-y-3 p-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted">Plataforma</span>
                <select
                  value={draft.salesPlatform}
                  onChange={(e) => updateDraft("salesPlatform", e.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-muted">Moeda</span>
                <select
                  value={draft.currency}
                  onChange={(e) => updateDraft("currency", e.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
                >
                  <option value="BRL">BRL (R$)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                </select>
              </label>

              <label className="col-span-2 block space-y-1 sm:col-span-1">
                <span className="text-[11px] font-medium text-muted">Fonte do ticket</span>
                <select
                  value={draft.dataSource}
                  onChange={(e) =>
                    updateDraft("dataSource", e.target.value === "observed" ? "observed" : "manual")
                  }
                  className="h-10 w-full rounded-lg border border-line bg-app px-3 text-xs text-fg outline-none focus:border-primary"
                >
                  <option value="manual">Manual</option>
                  <option value="observed">Dados reais aprovados</option>
                </select>
              </label>
            </div>

            {activeObserved && (
              <div className="rounded-lg border border-line bg-app/60 px-3 py-2 text-[11px] text-muted">
                Histórico observado ({draft.linkedProductName || "dashboard"}):{" "}
                <span className="metric font-semibold text-fg">
                  {activeObserved.approvedOrdersCount} pedidos aprovados
                </span>
                {activeObserved.observedGrossAvgTicket !== null && (
                  <>
                    {" "}· Ticket bruto:{" "}
                    <span className="metric font-semibold text-fg">
                      {fmtMoney(activeObserved.observedGrossAvgTicket, draft.currency)}
                    </span>
                  </>
                )}
                {activeObserved.observedOrderBumpRate !== null && (
                  <>
                    {" "}· OB:{" "}
                    <span className="metric font-semibold text-fg">
                      {activeObserved.observedOrderBumpRate.toFixed(1)}%
                    </span>
                  </>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <NumberField
                label="Preço principal"
                value={draft.mainPrice}
                onChange={(v) => updateDraft("mainPrice", v)}
              />
              <NumberField
                label="Ticket médio estimado"
                value={draft.estimatedAvgTicket}
                onChange={(v) => updateDraft("estimatedAvgTicket", v)}
              />
              <NumberField
                label="% líquido / comissão"
                value={draft.netPercent}
                suffix="%"
                onChange={(v) => updateDraft("netPercent", Math.min(100, v))}
              />
            </div>

            <label className="flex items-start gap-2.5 rounded-lg border border-line bg-elevated/35 px-3 py-2.5 text-xs">
              <input
                type="checkbox"
                checked={draft.revenueIsAlreadyNet}
                onChange={(e) => updateDraft("revenueIsAlreadyNet", e.target.checked)}
                className="mt-0.5 size-4 rounded border-line accent-primary"
              />
              <span>
                <span className="font-medium text-fg">
                  Receita informada já é líquida de taxas e impostos
                </span>
                <span className="block text-[10px] text-muted">
                  Evita desconto duplicado ao não subtrair novamente taxas de plataforma e impostos.
                </span>
              </span>
            </label>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <NumberField
                label="Taxa plataforma"
                value={draft.platformFeePercent}
                suffix="%"
                onChange={(v) => updateDraft("platformFeePercent", Math.min(100, v))}
              />
              <NumberField
                label="Taxa fixa"
                value={draft.platformFeeFixed}
                onChange={(v) => updateDraft("platformFeeFixed", v)}
              />
              <NumberField
                label="Impostos"
                value={draft.taxPercent}
                suffix="%"
                onChange={(v) => updateDraft("taxPercent", Math.min(100, v))}
              />
              <NumberField
                label="Outros custos/venda"
                value={draft.otherCostPerSale}
                onChange={(v) => updateDraft("otherCostPerSale", v)}
              />
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <NumberField
                label="Margem desejada"
                value={draft.desiredMarginPercent}
                suffix="%"
                onChange={(v) => updateDraft("desiredMarginPercent", Math.min(99, v))}
              />
              <NumberField
                label="Limite gasto teste"
                value={draft.testSpendLimit}
                onChange={(v) => updateDraft("testSpendLimit", v)}
              />
              <NumberField
                label="Mín. cliques análise"
                value={draft.minDataClicks}
                step="1"
                onChange={(v) => updateDraft("minDataClicks", Math.round(v))}
              />
              <NumberField
                label="Mín. compras análise"
                value={draft.minDataPurchases}
                step="1"
                onChange={(v) => updateDraft("minDataPurchases", Math.round(v))}
              />
            </div>
          </div>
        </Card>

        {/* Live Low Ticket Baseline Calculator */}
        <Card className="overflow-hidden">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Calculator className="size-4 text-primary" />
                Calculadora de linha de base Low Ticket
              </span>
            }
            description="Referências iniciais editáveis sobre o ticket. Não alteram campanhas automaticamente."
          />
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { label: "CPV máximo", pct: draft.baselineParams.cpvMaxPercent, val: financials.baseline.cpvMax },
                { label: "CPI máximo", pct: draft.baselineParams.cpiMaxPercent, val: financials.baseline.cpiMax },
                { label: "CPA ideal", pct: draft.baselineParams.cpaIdealPercent, val: financials.baseline.cpaIdeal },
                { label: "CPA aceitável", pct: draft.baselineParams.cpaAcceptablePercent, val: financials.baseline.cpaAcceptable },
                { label: "CPA atenção", pct: draft.baselineParams.cpaAttentionPercent, val: financials.baseline.cpaAttention },
                { label: "Orç. ref. conjunto", pct: draft.baselineParams.adsetBudgetPercent, val: financials.baseline.referenceAdsetBudget },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-line bg-elevated/40 p-3">
                  <p className="text-[10px] font-medium text-muted uppercase">{item.label}</p>
                  <p className="metric mt-1 text-sm font-semibold text-fg">
                    {fmtMoney(item.val, draft.currency)}
                  </p>
                  <p className="metric text-[10px] text-muted">{item.pct}% do ticket</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-primary/30 bg-primary/8 px-3 py-2.5 text-xs">
              <p className="font-medium text-fg">
                CPA ideal priorizado:{" "}
                <span className="metric text-primary">
                  {fmtMoney(financials.cpaIdealReference, draft.currency)}
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {financials.cpaIdealSource === "financial_viability"
                  ? "Baseado na menor referência entre viabilidade financeira real e regra genérica de 35% do ticket."
                  : financials.cpaIdealSource === "unviable"
                    ? "Oferta inviável com os custos atuais — revise preço, ticket ou taxas."
                    : "Baseado na referência genérica de equilíbrio."}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <NumberField
                label="CPV máx."
                suffix="%"
                value={draft.baselineParams.cpvMaxPercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, cpvMaxPercent: v })
                }
              />
              <NumberField
                label="CPI máx."
                suffix="%"
                value={draft.baselineParams.cpiMaxPercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, cpiMaxPercent: v })
                }
              />
              <NumberField
                label="CPA ideal"
                suffix="%"
                value={draft.baselineParams.cpaIdealPercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, cpaIdealPercent: v })
                }
              />
              <NumberField
                label="CPA aceitável"
                suffix="%"
                value={draft.baselineParams.cpaAcceptablePercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, cpaAcceptablePercent: v })
                }
              />
              <NumberField
                label="CPA atenção"
                suffix="%"
                value={draft.baselineParams.cpaAttentionPercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, cpaAttentionPercent: v })
                }
              />
              <NumberField
                label="Orç. conjunto"
                suffix="%"
                value={draft.baselineParams.adsetBudgetPercent}
                onChange={(v) =>
                  updateDraft("baselineParams", { ...draft.baselineParams, adsetBudgetPercent: v })
                }
              />
            </div>
          </div>
        </Card>
      </div>

      {/* 4. Customizable Metric Thresholds */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Faixas de classificação personalizadas"
          description="Defina os limites de Saudável, Atenção e Crítico para esta oferta."
        />
        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">CPM ({draft.currency})</p>
            <NumberField
              label="Saudável abaixo de"
              value={draft.thresholds.cpmHealthyMax}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, cpmHealthyMax: v })
              }
            />
            <NumberField
              label="Atenção até"
              value={draft.thresholds.cpmAttentionMax}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, cpmAttentionMax: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">CPV (% do ticket)</p>
            <NumberField
              label="Saudável abaixo de"
              suffix="%"
              value={draft.thresholds.cpvHealthyMaxPercent}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, cpvHealthyMaxPercent: v })
              }
            />
            <NumberField
              label="Atenção até"
              suffix="%"
              value={draft.thresholds.cpvAttentionMaxPercent}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, cpvAttentionMaxPercent: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">Connect Rate (%)</p>
            <NumberField
              label="Saudável acima de"
              suffix="%"
              value={draft.thresholds.connectRateHealthyMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, connectRateHealthyMin: v })
              }
            />
            <NumberField
              label="Atenção a partir de"
              suffix="%"
              value={draft.thresholds.connectRateAttentionMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, connectRateAttentionMin: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">Página → Checkout (%)</p>
            <NumberField
              label="Saudável acima de"
              suffix="%"
              value={draft.thresholds.pageToCheckoutHealthyMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, pageToCheckoutHealthyMin: v })
              }
            />
            <NumberField
              label="Atenção a partir de"
              suffix="%"
              value={draft.thresholds.pageToCheckoutAttentionMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, pageToCheckoutAttentionMin: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">Página → Compra (%)</p>
            <NumberField
              label="Saudável acima de"
              suffix="%"
              value={draft.thresholds.pageToPurchaseHealthyMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, pageToPurchaseHealthyMin: v })
              }
            />
            <NumberField
              label="Atenção a partir de"
              suffix="%"
              value={draft.thresholds.pageToPurchaseAttentionMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, pageToPurchaseAttentionMin: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">Conversão Checkout (%)</p>
            <NumberField
              label="Saudável acima de"
              suffix="%"
              value={draft.thresholds.checkoutConvHealthyMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, checkoutConvHealthyMin: v })
              }
            />
            <NumberField
              label="Atenção a partir de"
              suffix="%"
              value={draft.thresholds.checkoutConvAttentionMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, checkoutConvAttentionMin: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">Order Bump (%)</p>
            <NumberField
              label="Saudável acima de"
              suffix="%"
              value={draft.thresholds.orderBumpConvHealthyMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, orderBumpConvHealthyMin: v })
              }
            />
            <NumberField
              label="Atenção a partir de"
              suffix="%"
              value={draft.thresholds.orderBumpConvAttentionMin}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, orderBumpConvAttentionMin: v })
              }
            />
          </div>

          <div className="space-y-2 rounded-xl border border-line bg-app/50 p-3">
            <p className="text-xs font-semibold text-fg">ROAS (múltiplo)</p>
            <div className="grid grid-cols-2 gap-2">
              <NumberField
                label="Saudável >"
                suffix="x"
                value={draft.thresholds.roasHealthyMin}
                onChange={(v) =>
                  updateDraft("thresholds", { ...draft.thresholds, roasHealthyMin: v })
                }
              />
              <NumberField
                label="Atenção ≥"
                suffix="x"
                value={draft.thresholds.roasAttentionMin}
                onChange={(v) =>
                  updateDraft("thresholds", { ...draft.thresholds, roasAttentionMin: v })
                }
              />
            </div>
            <NumberField
              label="Crítico abaixo de"
              suffix="x"
              value={draft.thresholds.roasCriticalMax}
              onChange={(v) =>
                updateDraft("thresholds", { ...draft.thresholds, roasCriticalMax: v })
              }
            />
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted">
                Faixa {draft.thresholds.roasCriticalMax}x–{draft.thresholds.roasAttentionMin}x
              </span>
              <select
                value={draft.thresholds.roasGapClassification}
                onChange={(e) =>
                  updateDraft("thresholds", {
                    ...draft.thresholds,
                    roasGapClassification: e.target.value as MetricClassification,
                  })
                }
                className="h-9 w-full rounded-lg border border-line bg-app px-2 text-xs text-fg outline-none focus:border-primary"
              >
                <option value="undefined">Não definida</option>
                <option value="attention">Atenção</option>
                <option value="critical">Crítico</option>
                <option value="healthy">Saudável</option>
              </select>
            </label>
          </div>
        </div>
      </Card>

      {/* 5. Centralized Metric Catalog */}
      <Card className="overflow-hidden">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <BookOpen className="size-4 text-primary" />
              Catálogo centralizado de métricas
            </span>
          }
          description="Fórmulas, origens (Meta vs. RRBfy) e requisitos mínimos de leitura."
          action={
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted" />
              <input
                type="search"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar métrica…"
                className="h-9 w-full rounded-lg border border-line bg-app pr-3 pl-8 text-xs text-fg outline-none focus:border-primary"
              />
            </div>
          }
        />
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-line px-4 py-2.5">
          {(Object.keys(FUNNEL_LABELS) as Array<FunnelStage | "all">).map((stage) => (
            <button
              key={stage}
              type="button"
              onClick={() => setCatalogStage(stage)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors",
                catalogStage === stage
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-line bg-app text-muted hover:text-fg",
              )}
            >
              {FUNNEL_LABELS[stage]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2.5 p-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredCatalog.map((m) => {
            const src = sourceBadge(m.source);
            return (
              <div
                key={m.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-app/55 p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-fg">
                        {m.acronym} — {m.name}
                      </span>
                    </div>
                    <Badge tone={src.tone}>{src.label}</Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted">{m.description}</p>
                  <p className="rounded bg-elevated/60 px-2 py-1 font-mono text-[10px] text-fg/90">
                    {m.formula}
                  </p>
                </div>
                <div className="space-y-0.5 border-t border-line/60 pt-2 text-[10px] text-muted">
                  <p>
                    <strong className="text-fg/80">Origem:</strong> {m.sourceNote}
                  </p>
                  <p>
                    <strong className="text-fg/80">Classificação:</strong> {m.classificationRule}
                  </p>
                  <p>
                    <strong className="text-fg/80">Mínimo:</strong> {m.minDataRequirement}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

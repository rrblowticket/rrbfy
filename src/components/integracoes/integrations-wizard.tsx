"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  FlaskConical,
  Link2,
  Loader2,
  Megaphone,
  Pencil,
  Plus,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Trash2,
  Webhook,
  X,
} from "lucide-react";
import { useDashboards } from "@/components/providers/dashboard-provider";
import { LogoMark } from "@/components/brand/logo";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PixelPanel, type PixelConfigItem } from "./pixel-panel";
import { TestsPanel } from "./tests-panel";
import { WebhookTestPanel } from "./webhook-test-panel";
import { CapiEventsTestPanel } from "./capi-events-test-panel";
import { cn } from "@/lib/utils";
import type { AdUtmAuditItem } from "@/lib/tracking/meta-ad-utm-audit";

const META_UTM_TEMPLATE =
  "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}";

type MetaBusinessItem = {
  id: string;
  name: string;
  isPersonal: boolean;
  accountCount: number;
};

type AdAccountItem = {
  id: string;
  platform: string;
  account_id: string;
  name: string;
  status: string;
  last_sync_at: string | null;
  profile_name: string | null;
  selected: boolean;
  dashboard_id: string | null;
  has_token: boolean;
  business_id?: string | null;
  business_name?: string | null;
};

type WebhookItem = {
  id: string;
  platform: string;
  name: string;
  secret_token: string;
  status: string;
  created_at: string;
  client_id: string | null;
  has_client_secret: boolean;
  client_secret_masked: string | null;
  has_hottok: boolean;
  hottok_masked: string | null;
};

type SharedHotmartInfo = {
  connected: boolean;
  id?: string | null;
  hasApiCredentials: boolean;
  name: string | null;
  client_id?: string | null;
  secret_token: string | null;
};

type DashboardWizardRow = {
  id: string;
  name: string;
  wizard_step: number;
  ad_platforms: string[];
  strategies: string[];
  scripts_installed: boolean;
  utms_confirmed: boolean;
  diagnostic_status: string;
};

const STEPS = [
  { id: 1, label: "Plataformas" },
  { id: 2, label: "Estratégia" },
  { id: 3, label: "Meta Ads" },
  { id: 4, label: "Fonte de Vendas" },
  { id: 5, label: "Scripts" },
  { id: 6, label: "UTMs" },
  { id: 7, label: "Diagnóstico" },
  { id: 8, label: "Pixels" },
];

const AD_PLATFORMS = [
  { id: "meta", label: "Meta (Facebook / Instagram)" },
  { id: "google", label: "Google Ads" },
  { id: "tiktok", label: "TikTok Ads" },
  { id: "kwai", label: "Kwai Ads" },
  { id: "taboola", label: "Taboola" },
];

const STRATEGIES = [
  { id: "Página de Vendas", label: "Página de Vendas" },
  { id: "VSL / Quiz", label: "VSL / Quiz" },
  { id: "Checkout Direto", label: "Checkout Direto" },
];

const CHECKOUT_PLATFORMS = [
  { id: "hotmart", label: "Hotmart", badge: "2.0.0 (Recomendado)" },
  { id: "kiwify", label: "Kiwify" },
  { id: "cakto", label: "Cakto" },
  { id: "kirvano", label: "Kirvano" },
  { id: "mercadopago", label: "Mercado Pago" },
];

function CopyBtn({ text, label = "Copiar" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      }}
    >
      {copied ? <Check className="text-positive" /> : <Copy />}
      {copied ? "Copiado" : label}
    </Button>
  );
}

const emptySub = () => () => {};
function useOrigin() {
  return useSyncExternalStore(
    emptySub,
    () => window.location.origin,
    () => "",
  );
}

export function IntegrationsWizard() {
  const { current } = useDashboards();
  return <DashboardIntegrationsWizard key={current?.id} />;
}

function DashboardIntegrationsWizard() {
  const { current, markUpdated } = useDashboards();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const origin = useOrigin();

  const [advancedTestsOpen,setAdvancedTestsOpen] = useState(false);
  const [testWebhookId,setTestWebhookId] = useState("");
  const [testPixelId,setTestPixelId] = useState("");
  const [hubTab, setHubTab] = useState<"wizard" | "utms" | "pixel" | "testes">("wizard");
  const [step, setStep] = useState(1);
  const [adPlatforms, setAdPlatforms] = useState<string[]>(["meta"]);
  const [strategies, setStrategies] = useState<string[]>(["Página de Vendas"]);
  const [scriptsInstalled, setScriptsInstalled] = useState(false);
  const [utmsConfirmed, setUtmsConfirmed] = useState(false);

  const [accounts, setAccounts] = useState<AdAccountItem[]>([]);
  const [businesses, setBusinesses] = useState<MetaBusinessItem[]>([]);
  const [selectedBmId, setSelectedBmId] = useState<string>("");
  const [savingAccount, setSavingAccount] = useState(false);
  const [refreshingAccounts, setRefreshingAccounts] = useState(false);
  const [clearingAccounts, setClearingAccounts] = useState(false);
  const [metaRefreshFeedback, setMetaRefreshFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const metaAccounts = accounts.filter((account) => account.platform === "meta");
  const selectedMetaAccounts = metaAccounts.filter((account) => account.selected);
  const trackedAccountId = selectedMetaAccounts.length === 1 ? selectedMetaAccounts[0].id : "";
  const activeBmId =
    selectedBmId ||
    selectedMetaAccounts[0]?.business_id ||
    businesses[0]?.id ||
    "all";
  const bmFilteredMetaAccounts =
    activeBmId === "all"
      ? metaAccounts
      : metaAccounts.filter(
          (account) => (account.business_id || "personal") === activeBmId,
        );
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [pixels, setPixels] = useState<PixelConfigItem[]>([]);
  const [sharedHotmart, setSharedHotmart] = useState<SharedHotmartInfo | null>(null);
  const [hotmartSyncing, setHotmartSyncing] = useState(false);
  const [hotmartSyncResult, setHotmartSyncResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Modal Meta OAuth / Multi-login
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthCopied, setOauthCopied] = useState(false);
  const [showManualToken, setShowManualToken] = useState(false);
  const [manualAccToken, setManualAccToken] = useState("");

  // Modal Webhook Hotmart / Checkout
  const [whModalOpen, setWhModalOpen] = useState(false);
  const [editingWebhookId, setEditingWebhookId] = useState<string | null>(null);
  const [whPlatform, setWhPlatform] = useState("hotmart");
  const [whName, setWhName] = useState("Hotmart");
  const [whClientId, setWhClientId] = useState("");
  const [whClientSecret, setWhClientSecret] = useState("");
  const [whHottok, setWhHottok] = useState("");
  const [whError, setWhError] = useState<string | null>(null);
  const [createdWebhook, setCreatedWebhook] = useState<WebhookItem | null>(null);

  // Diagnóstico
  const [diagAccountId, setDiagAccountId] = useState("");
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagResult, setDiagResult] = useState<{
    status: "approved" | "warning" | "incorrect";
    issues: string[];
    checkedAds: number;
    checkedOrders: number;
    metaLiveChecked?: boolean;
    adAudits?: AdUtmAuditItem[];
    orderSummary?: {
      totalDashboardOrders: number;
      syntheticTestOrdersCount: number;
      realOrdersCount: number;
      realWithFullUtmsCount: number;
      realMissingUtmsCount: number;
      emptyOriginFromHotmartCount: number;
    };
  } | null>(null);

  const loadAll = useCallback(async (silent = true) => {
    if (!current?.id) return;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(
        `/api/integrations?dashboardId=${encodeURIComponent(current.id)}`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        businesses?: MetaBusinessItem[];
        accounts?: AdAccountItem[];
        webhooks?: WebhookItem[];
        pixels?: PixelConfigItem[];
        dashboards?: DashboardWizardRow[];
        sharedHotmart?: SharedHotmartInfo;
      };
      if (json.ok) {
        setBusinesses(json.businesses ?? []);
        setAccounts(json.accounts ?? []);
        setWebhooks(json.webhooks ?? []);
        setPixels(json.pixels ?? []);
        setSharedHotmart(json.sharedHotmart ?? null);

        const dash =
          (json.dashboards ?? []).find((d) => d.id === current.id) ??
          (json.dashboards ?? [])[0];
        if (dash) {
          const qsStep =
            typeof window !== "undefined"
              ? Number(new URLSearchParams(window.location.search).get("step") ?? "0")
              : 0;
          const validQsStep = qsStep >= 1 && qsStep <= 8 ? qsStep : null;
          setStep(validQsStep ?? dash.wizard_step ?? 1);
          setAdPlatforms(dash.ad_platforms?.length ? dash.ad_platforms : ["meta"]);
          setStrategies(dash.strategies?.length ? dash.strategies : ["Página de Vendas"]);
          setScriptsInstalled(Boolean(dash.scripts_installed));
          setUtmsConfirmed(Boolean(dash.utms_confirmed));
        }

        const firstSelected = (json.accounts ?? []).find((a) => a.selected);
        setDiagAccountId(firstSelected ? firstSelected.id : "");
      }
    } finally {
      setLoading(false);
    }
  }, [current?.id]);

  useEffect(() => {
    if (!current?.id) return;
    let cancelled = false;
    fetch(`/api/integrations?dashboardId=${encodeURIComponent(current.id)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then(
        (json: {
          ok?: boolean;
          businesses?: MetaBusinessItem[];
          accounts?: AdAccountItem[];
          webhooks?: WebhookItem[];
          pixels?: PixelConfigItem[];
          dashboards?: DashboardWizardRow[];
          sharedHotmart?: SharedHotmartInfo;
        }) => {
          if (cancelled) return;
          if (json.ok) {
            setBusinesses(json.businesses ?? []);
            setAccounts(json.accounts ?? []);
            setWebhooks(json.webhooks ?? []);
            setPixels(json.pixels ?? []);
            setSharedHotmart(json.sharedHotmart ?? null);

            const dash =
              (json.dashboards ?? []).find((d) => d.id === current.id) ??
              (json.dashboards ?? [])[0];
            if (dash) {
              const qsStep =
                typeof window !== "undefined"
                  ? Number(new URLSearchParams(window.location.search).get("step") ?? "0")
                  : 0;
              const validQsStep = qsStep >= 1 && qsStep <= 8 ? qsStep : null;
              setStep(validQsStep ?? dash.wizard_step ?? 1);
              setAdPlatforms(dash.ad_platforms?.length ? dash.ad_platforms : ["meta"]);
              setStrategies(dash.strategies?.length ? dash.strategies : ["Página de Vendas"]);
              setScriptsInstalled(Boolean(dash.scripts_installed));
              setUtmsConfirmed(Boolean(dash.utms_confirmed));
            }

            const firstSelected = (json.accounts ?? []).find((a) => a.selected);
            setDiagAccountId(firstSelected ? firstSelected.id : "");
          }
          setLoading(false);
        },
      )
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [current?.id]);

  async function persistWizard(patch: Record<string, unknown>) {
    if (!current?.id) return;
    setSaving(true);
    await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "update_wizard",
        dashboard_id: current.id,
        ...patch,
      }),
    }).catch(() => null);
    setSaving(false);
  }

  async function goToStep(next: number) {
    setStep(next);
    await persistWizard({ wizard_step: next });
  }

  async function openMetaModal() {
    setMetaModalOpen(true);
    setOauthLoading(true);
    setOauthError(null);
    setOauthUrl(null);
    try {
      const res = await fetch(
        `/api/meta/oauth/url?dashboardId=${encodeURIComponent(current?.id ?? "")}`,
      );
      const json = (await res.json()) as { ok?: boolean; url?: string; error?: string };
      if (json.ok && json.url) setOauthUrl(json.url);
      else setOauthError(json.error ?? null);
    } finally {
      setOauthLoading(false);
    }
  }

  async function saveManualAccount() {
    if (!manualAccToken.trim()) {
      setOauthError("Cole o Token de Acesso da Meta.");
      return;
    }
    setSaving(true);
    setOauthError(null);
    const res = await fetch("/api/meta/connect-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        access_token: manualAccToken.trim(),
        dashboard_id: current?.id ?? null,
      }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    setSaving(false);
    if (!res.ok || !json.ok) {
      setOauthError(json.error ?? "Erro ao buscar contas pelo token.");
      return;
    }
    setManualAccToken("");
    setShowManualToken(false);
    setMetaModalOpen(false);
    await loadAll();
  }

  async function selectTrackedAccount(id: string) {
    if (!current?.id || !id) return;
    setSavingAccount(true);
    setAccountError(null);
    try {
      const res = await fetch("/api/meta/select-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dashboard_id: current.id,
          account_id: id,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        id?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Não foi possível salvar a conta de anúncios.");
      }
      const nextId = json.id || id;
      setAccounts((previous) =>
        previous.map((account) =>
          account.platform === "meta"
            ? { ...account, selected: account.id === nextId || account.id === id }
            : account,
        ),
      );
      const picked = metaAccounts.find((a) => a.id === id || a.id === nextId);
      if (picked?.business_id) {
        setSelectedBmId(picked.business_id);
      }
      setDiagAccountId(nextId);
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : "Erro ao salvar a conta de anúncios.");
    } finally {
      setSavingAccount(false);
    }
  }

  async function refreshMetaAccounts() {
    if (!current?.id) return;
    setRefreshingAccounts(true);
    setMetaRefreshFeedback(null);
    setAccountError(null);
    try {
      const res = await fetch("/api/meta/refresh-accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dashboard_id: current.id }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        discovered?: number;
        added?: number;
        updated?: number;
        warning?: string | null;
        error?: string | null;
      };
      if (!res.ok || !json.ok) {
        setMetaRefreshFeedback({
          ok: false,
          text:
            json.error ??
            json.warning ??
            "Não foi possível buscar novas contas na Meta.",
        });
      } else {
        const added = Number(json.added ?? 0);
        const discovered = Number(json.discovered ?? 0);
        const base =
          added > 0
            ? `${discovered} conta(s) encontrada(s) na Meta (${added} nova(s) adicionada(s)). Selecione a conta desejada abaixo.`
            : `${discovered} conta(s) sincronizada(s) com a Meta.`;
        setMetaRefreshFeedback({
          ok: true,
          text: json.warning ? `${base} Aviso: ${json.warning}` : base,
        });
      }
      await loadAll(false);
    } catch {
      setMetaRefreshFeedback({
        ok: false,
        text: "Falha de rede ao consultar contas na Meta.",
      });
    } finally {
      setRefreshingAccounts(false);
    }
  }

  async function clearDashboardMetaAccounts() {
    if (!current?.id) return;
    const confirmed = window.confirm(
      "Remover todas as contas Meta vinculadas a este dashboard? Os outros dashboards não serão afetados.",
    );
    if (!confirmed) return;

    setClearingAccounts(true);
    setMetaRefreshFeedback(null);
    setAccountError(null);
    try {
      const res = await fetch(
        `/api/integrations?type=dashboard_meta_accounts&dashboardId=${encodeURIComponent(current.id)}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setMetaRefreshFeedback({
          ok: false,
          text:
            json.error ??
            "Não foi possível remover as contas Meta deste dashboard.",
        });
        return;
      }
      setBusinesses([]);
      setSelectedBmId("");
      setAccounts((prev) => prev.filter((a) => a.platform !== "meta"));
      setDiagAccountId("");
      setMetaRefreshFeedback({
        ok: true,
        text: "Contas Meta deste dashboard removidas. Clique em “Adicionar perfil” para conectar um novo perfil.",
      });
      await loadAll(false);
    } catch {
      setMetaRefreshFeedback({
        ok: false,
        text: "Falha de rede ao limpar as contas Meta deste dashboard.",
      });
    } finally {
      setClearingAccounts(false);
    }
  }

  function openEditWebhook(w: WebhookItem) {
    setEditingWebhookId(w.id);
    setWhPlatform(w.platform);
    setWhName(w.name);
    setWhClientId(w.client_id ?? "");
    setWhClientSecret("");
    setWhHottok("");
    setWhError(null);
    setCreatedWebhook(null);
    setWhModalOpen(true);
  }

  async function saveWebhook() {
    setWhError(null);
    setSaving(true);
    const isEditing = Boolean(editingWebhookId);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        isEditing
          ? {
              action: "update_webhook",
              id: editingWebhookId,
              name: whName,
              client_id: whClientId,
              client_secret: whClientSecret,
              hottok: whHottok,
            }
          : {
              action: "create_webhook",
              platform: whPlatform,
              name: whName,
              client_id: whClientId,
              client_secret: whClientSecret,
              hottok: whHottok,
              dashboard_id: current?.id ?? null,
            },
      ),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      webhook?: WebhookItem;
    };
    setSaving(false);
    if (!res.ok || !json.ok || !json.webhook) {
      setWhError(
        json.error ?? (isEditing ? "Erro ao atualizar webhook." : "Erro ao criar webhook."),
      );
      return;
    }
    if (isEditing) {
      setWhModalOpen(false);
      setEditingWebhookId(null);
    } else {
      setCreatedWebhook(json.webhook);
    }
    setWhClientId("");
    setWhClientSecret("");
    setWhHottok("");
    await loadAll();
  }

  async function runDiagnose() {
    setDiagLoading(true);
    setDiagResult(null);
    const res = await fetch("/api/meta/diagnose", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ad_account_id: diagAccountId,
        dashboard_id: current?.id ?? null,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      status?: "approved" | "warning" | "incorrect";
      issues?: string[];
      checkedAds?: number;
      checkedOrders?: number;
      metaLiveChecked?: boolean;
      adAudits?: AdUtmAuditItem[];
      orderSummary?: {
        totalDashboardOrders: number;
        syntheticTestOrdersCount: number;
        realOrdersCount: number;
        realWithFullUtmsCount: number;
        realMissingUtmsCount: number;
        emptyOriginFromHotmartCount: number;
      };
    };
    setDiagLoading(false);
    if (json.ok && json.status) {
      setDiagResult({
        status: json.status,
        issues: json.issues ?? [],
        checkedAds: json.checkedAds ?? 0,
        checkedOrders: json.checkedOrders ?? 0,
        metaLiveChecked: Boolean(json.metaLiveChecked),
        adAudits: json.adAudits ?? [],
        orderSummary: json.orderSummary,
      });
    }
  }

  async function deleteItem(type: "webhook" | "pixel" | "account", id: string) {
    await fetch(`/api/integrations?type=${type}&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadAll();
  }

  async function syncHotmartNow() {
    setHotmartSyncing(true);
    setHotmartSyncResult(null);
    try {
      const res = await fetch("/api/hotmart/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dashboardId: current?.id ?? null }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        connected?: boolean;
        synced?: number;
        validatedTests?: number;
        error?: string | null;
      };
      if (!res.ok || json.error) {
        setHotmartSyncResult({
          ok: false,
          text: json.error ?? "Erro ao consultar a API oficial da Hotmart.",
        });
      } else if (!json.connected) {
        setHotmartSyncResult({
          ok: false,
          text: "Client ID e Client Secret da Hotmart não estão configurados no webhook.",
        });
      } else {
        const extraTest =
          json.validatedTests && json.validatedTests > 0
            ? ` (${json.validatedTests} teste(s) validado(s))`
            : "";
        setHotmartSyncResult({
          ok: true,
          text: `Pedidos deste dashboard atualizados: ${json.synced ?? 0} pedido(s) verificado(s)${extraTest}.`,
        });
        markUpdated();
      }
    } catch {
      setHotmartSyncResult({
        ok: false,
        text: "Falha de conexão ao sincronizar Hotmart.",
      });
    } finally {
      setHotmartSyncing(false);
    }
  }

  const scriptTag = `<script src="${origin || "https://seu-dominio.vercel.app"}/api/utm-script.js" async></script>`;
  const webhookUrl = (w: Pick<WebhookItem, "platform" | "secret_token">) =>
    `${origin || "https://seu-dominio.vercel.app"}/api/webhooks/${w.platform}?token=${w.secret_token}`;

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Abas superiores: Assistente | UTMs | Pixel | Testes */}
      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-3">
        {[
          { id: "wizard" as const, label: "Assistente", icon: Sparkles },
          { id: "utms" as const, label: "UTMs & Scripts", icon: Link2 },
          { id: "pixel" as const, label: "Pixel", icon: Code2 },
          { id: "testes" as const, label: "Testes", icon: FlaskConical },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setHubTab(t.id)}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
              hubTab === t.id
                ? "bg-primary text-white"
                : "text-muted hover:bg-elevated hover:text-fg",
            )}
          >
            <t.icon className="size-4" />
            {t.label}
          </button>
        ))}
      </div>

      {hubTab === "utms" && (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Script de UTMs para Página de Vendas"
              description="Cole este script no <head> da sua página de vendas para capturar as UTMs e repassar para o checkout (Hotmart, Kiwify, Cakto, etc.)."
            />
            <div className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app p-3">
                <code className="font-mono text-xs break-all text-positive-bright">
                  {scriptTag}
                </code>
                <CopyBtn text={scriptTag} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app p-3">
                <code className="font-mono text-xs break-all text-fg">
                  {"utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}"}
                </code>
                <CopyBtn
                  text={
                    "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}"
                  }
                  label="Copiar UTMs Meta"
                />
              </div>
            </div>
          </Card>
        </div>
      )}

      {hubTab === "pixel" && (
        <PixelPanel
          pixels={pixels}
          dashboardId={current?.id ?? null}
          origin={origin}
          onReload={loadAll}
          metaAccounts={metaAccounts}
          onTestCapi={id=>{setTestPixelId(id);setHubTab("testes");}}
        />
      )}

      {hubTab === "testes" && (
        <div className="space-y-4">
          <WebhookTestPanel key={`webhook-${current?.id ?? "none"}`} dashboardId={current?.id ?? null} webhooks={webhooks} initialWebhookId={testWebhookId} />
          <CapiEventsTestPanel key={`capi-${current?.id ?? "none"}`} dashboardId={current?.id ?? null} pixels={pixels} purpose="connection" onReload={loadAll} initialPixelId={testPixelId} />
          <CapiEventsTestPanel key={`page-${current?.id ?? "none"}`} dashboardId={current?.id ?? null} pixels={pixels} purpose="page" onReload={loadAll} initialPixelId={testPixelId} />
          <details open={advancedTestsOpen} onToggle={e=>setAdvancedTestsOpen(e.currentTarget.open)} className="rounded-xl border border-line p-3">
            <summary className="cursor-pointer text-sm text-muted">Testes avançados e histórico de funil</summary>
            {advancedTestsOpen && <div className="mt-3 space-y-3">
              {pixels.some(p=>p.is_dedicated_test) && <CapiEventsTestPanel key={`advanced-${current?.id ?? "none"}`} dashboardId={current?.id ?? null} pixels={pixels.filter(p=>p.is_dedicated_test)} purpose="advanced" onReload={loadAll} />}
              <TestsPanel dashboardId={current?.id ?? null} />
            </div>}
          </details>
        </div>
      )}

      {hubTab === "wizard" && (
      <>
      {/* Stepper do Assistente */}
      <div className="card p-3 sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Sparkles className="size-4 text-primary" />
            <span>
              Assistente de configuração —{" "}
              <strong className="text-fg">
                Dashboard {current?.name ?? "Principal"}
              </strong>
            </span>
          </div>
          {saving && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <Loader2 className="size-3 animate-spin" /> Salvando...
            </span>
          )}
        </div>

        <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8">
          {STEPS.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => goToStep(s.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors",
                    active
                      ? "border-primary bg-primary/15 font-medium text-fg"
                      : done
                        ? "border-positive/30 bg-positive/10 text-positive"
                        : "border-line bg-app text-muted hover:bg-elevated hover:text-fg",
                  )}
                >
                  <span
                    className={cn(
                      "metric grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                      active
                        ? "bg-primary text-white"
                        : done
                          ? "bg-positive text-[#04140d]"
                          : "bg-elevated text-muted",
                    )}
                  >
                    {done ? <Check className="size-3" /> : s.id}
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* ETAPA 1: Plataformas de Anúncio */}
      {step === 1 && (
        <Card>
          <CardHeader
            title="Quais plataformas de anúncio você vai utilizar?"
            description="Selecione as plataformas de tráfego que serão conectadas a este dashboard."
          />
          <div className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {AD_PLATFORMS.map((p) => {
                const checked = adPlatforms.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors",
                      checked
                        ? "border-primary bg-primary/10 text-fg"
                        : "border-line bg-elevated/40 text-muted hover:border-[#36414f]",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setAdPlatforms((prev) =>
                          prev.includes(p.id)
                            ? prev.filter((x) => x !== p.id)
                            : [...prev, p.id],
                        )
                      }
                      className="size-4 accent-primary"
                    />
                    <span className="text-sm font-medium">{p.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end border-t border-line pt-4">
              <Button
                disabled={adPlatforms.length === 0}
                onClick={async () => {
                  await persistWizard({ ad_platforms: adPlatforms, wizard_step: 2 });
                  setStep(2);
                }}
              >
                Continuar <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 2: Estratégia */}
      {step === 2 && (
        <Card>
          <CardHeader
            title="Quais estratégias abaixo você vai utilizar?"
            description="Escolha como os visitantes chegam até o seu checkout."
          />
          <div className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-3">
              {STRATEGIES.map((s) => {
                const checked = strategies.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition-colors",
                      checked
                        ? "border-primary bg-primary/10 text-fg"
                        : "border-line bg-elevated/40 text-muted hover:border-[#36414f]",
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setStrategies((prev) =>
                          prev.includes(s.id)
                            ? prev.filter((x) => x !== s.id)
                            : [...prev, s.id],
                        )
                      }
                      className="size-4 accent-primary"
                    />
                    <span className="text-sm font-medium">{s.label}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(1)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button
                disabled={strategies.length === 0}
                onClick={async () => {
                  await persistWizard({ strategies, wizard_step: 3 });
                  setStep(3);
                }}
              >
                Continuar <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 3: Conectar Meta Ads */}
      {step === 3 && (
        <Card>
          <CardHeader
            title="Conectar Meta Ads"
            description="Autorize seu perfil do Facebook (inclusive via navegador multi-login como Dolphin Anty) e selecione a conta de anúncios."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {metaAccounts.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={savingAccount || refreshingAccounts || clearingAccounts}
                    onClick={() => void clearDashboardMetaAccounts()}
                    className="border-negative/30 text-negative hover:border-negative/60 hover:bg-negative/10"
                  >
                    {clearingAccounts ? (
                      <Loader2 className="animate-spin" />
                    ) : (
                      <Trash2 />
                    )}
                    {clearingAccounts ? "Limpando…" : "Limpar contas"}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={savingAccount || refreshingAccounts || clearingAccounts}
                  onClick={() => void refreshMetaAccounts()}
                >
                  <RefreshCw className={cn(refreshingAccounts && "animate-spin")} />
                  {refreshingAccounts ? "Buscando…" : "Atualizar"}
                </Button>
                <Button
                  size="sm"
                  disabled={savingAccount || refreshingAccounts || clearingAccounts}
                  onClick={openMetaModal}
                >
                  <Plus /> Adicionar perfil
                </Button>
              </div>
            }
          />
          <div className="space-y-5 p-5">
            {metaRefreshFeedback && (
              <div
                role={metaRefreshFeedback.ok ? "status" : "alert"}
                className={cn(
                  "rounded-lg border px-3.5 py-2.5 text-xs",
                  metaRefreshFeedback.ok
                    ? "border-positive/30 bg-positive/10 text-positive"
                    : "border-negative/30 bg-negative/10 text-negative",
                )}
              >
                {metaRefreshFeedback.text}
              </div>
            )}
            {metaAccounts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line bg-app/60 p-8 text-center">
                <Megaphone className="mx-auto mb-2 size-7 text-primary" />
                <p className="text-sm font-medium text-fg">
                  Nenhum perfil Meta conectado ainda
                </p>
                <p className="mt-1 text-xs text-muted">
                  Clique em <strong>Adicionar perfil</strong> para gerar o link OAuth para navegador multi-login ou conectar sua conta.
                </p>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label htmlFor="meta-tracked-bm" className="block text-sm font-medium text-fg">
                      1. Portfólio Empresarial (BM)
                    </label>
                    <select
                      id="meta-tracked-bm"
                      className="input w-full"
                      value={activeBmId}
                      disabled={loading || savingAccount}
                      onChange={(event) => {
                        const nextBm = event.target.value;
                        setSelectedBmId(nextBm);
                        const matching =
                          nextBm === "all"
                            ? metaAccounts
                            : metaAccounts.filter(
                                (a) => (a.business_id || "personal") === nextBm,
                              );
                        if (matching.length === 1) {
                          void selectTrackedAccount(matching[0].id);
                        }
                      }}
                    >
                      <option value="all">
                        Todos os portfólios ({metaAccounts.length})
                      </option>
                      {businesses.map((bm) => (
                        <option key={bm.id} value={bm.id}>
                          {bm.name} ({bm.accountCount})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="meta-tracked-account" className="block text-sm font-medium text-fg">
                      2. Conta de Anúncios
                    </label>
                    <select
                      id="meta-tracked-account"
                      className="input w-full"
                      value={
                        bmFilteredMetaAccounts.some((a) => a.id === trackedAccountId)
                          ? trackedAccountId
                          : ""
                      }
                      disabled={loading || savingAccount || bmFilteredMetaAccounts.length === 0}
                      onChange={(event) => void selectTrackedAccount(event.target.value)}
                    >
                      <option value="" disabled>
                        {bmFilteredMetaAccounts.length === 0
                          ? "Nenhuma conta nesta BM"
                          : "Selecione uma conta"}
                      </option>
                      {bmFilteredMetaAccounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.name} · ID {account.account_id}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {selectedMetaAccounts.length > 1 && (
                  <p className="text-xs text-muted">
                    Há várias contas marcadas. Escolha uma para retomar a sincronização da Meta.
                  </p>
                )}
                {savingAccount && <p role="status" className="text-xs text-muted">Salvando seleção…</p>}
                {accountError && <p role="alert" className="text-xs text-negative">{accountError}</p>}

                {Object.entries(
                  metaAccounts.reduce<Record<string, AdAccountItem[]>>((acc, item) => {
                    const group =
                      item.business_name ||
                      item.profile_name ||
                      "Sua conta (Pessoal)";
                    if (!acc[group]) acc[group] = [];
                    acc[group].push(item);
                    return acc;
                  }, {}),
                )
                  .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
                  .map(([bmName, groupAccounts]) => {
                    return (
                      <div
                        key={bmName}
                        className="overflow-hidden rounded-xl border border-line bg-elevated/25"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-elevated/50 px-4 py-3">
                          <span className="text-sm font-semibold text-fg">
                            {bmName}{" "}
                            <span className="metric text-xs font-normal text-muted">
                              ({groupAccounts.length}{" "}
                              {groupAccounts.length === 1 ? "conta" : "contas"})
                            </span>
                          </span>
                        </div>

                        <div className="divide-y divide-line">
                          {groupAccounts.map((acc) => {
                            const isSelected = Boolean(acc.selected);
                            return (
                              <div
                                key={acc.id}
                                className={cn(
                                  "flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-elevated/30",
                                  isSelected && "bg-primary/5",
                                )}
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-medium text-fg">
                                    {acc.name}
                                  </p>
                                  <p className="metric mt-0.5 text-xs text-muted">
                                    status:{" "}
                                    <span
                                      className={
                                        acc.status === "active"
                                          ? "text-positive"
                                          : "text-chart-amber"
                                      }
                                    >
                                      {acc.status === "active" ? "Ativa" : "Pausada"}
                                    </span>{" "}
                                    · ID {acc.account_id}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2.5">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant={isSelected ? "primary" : "secondary"}
                                    disabled={loading || savingAccount || isSelected}
                                    onClick={() => void selectTrackedAccount(acc.id)}
                                  >
                                    {isSelected ? (
                                      <>
                                        <Check className="size-3.5" /> Selecionada
                                      </>
                                    ) : (
                                      "Selecionar"
                                    )}
                                  </Button>
                                  <button
                                    type="button"
                                    disabled={loading || savingAccount}
                                    onClick={() => deleteItem("account", acc.id)}
                                    aria-label={`Remover ${acc.name}`}
                                    className="grid size-8 place-items-center rounded-lg text-muted hover:bg-negative/10 hover:text-negative"
                                  >
                                    <Trash2 className="size-4" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(2)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button onClick={() => goToStep(4)}>
                Próximos Passos <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 4: Conecte uma fonte de vendas (Hotmart e outros) */}
      {step === 4 && (
        <Card>
          <CardHeader
            title="Conecte uma fonte de vendas"
            description="Cadastre o webhook da Hotmart (versão 2.0.0) ou de outro checkout para atribuir suas vendas."
            action={
              <div className="flex flex-wrap items-center gap-2">
                {(webhooks.some((w) => w.platform === "hotmart") ||
                  sharedHotmart?.connected) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={syncHotmartNow}
                    disabled={hotmartSyncing}
                  >
                    <RefreshCw className={hotmartSyncing ? "animate-spin" : ""} />
                    Atualizar pedidos vinculados
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingWebhookId(null);
                    setWhPlatform("hotmart");
                    setWhName("Hotmart");
                    setWhClientId("");
                    setWhClientSecret("");
                    setWhHottok("");
                    setCreatedWebhook(null);
                    setWhError(null);
                    setWhModalOpen(true);
                  }}
                >
                  <Plus /> Adicionar Webhook
                </Button>
              </div>
            }
          />
          <div className="space-y-4 p-5">
            {hotmartSyncResult && (
              <div
                className={cn(
                  "rounded-xl border px-3.5 py-2.5 text-xs",
                  hotmartSyncResult.ok
                    ? "border-positive/30 bg-positive/10 text-positive"
                    : "border-negative/30 bg-negative/10 text-negative",
                )}
              >
                {hotmartSyncResult.text}
              </div>
            )}

            {webhooks.length === 0 ? (
              sharedHotmart?.connected ? (
                <div className="rounded-xl border border-positive/30 bg-positive/5 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 className="size-4 text-positive" />
                      <span className="text-sm font-semibold text-fg">
                        Hotmart integrada automaticamente nesta conta
                      </span>
                      <Badge tone="positive">Ativo</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {sharedHotmart.id && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            openEditWebhook({
                              id: sharedHotmart.id!,
                              platform: "hotmart",
                              name: sharedHotmart.name ?? "Hotmart",
                              secret_token: sharedHotmart.secret_token ?? "",
                              status: "active",
                              created_at: "",
                              client_id: sharedHotmart.client_id ?? null,
                              has_client_secret: sharedHotmart.hasApiCredentials,
                              client_secret_masked: null,
                              has_hottok: true,
                              hottok_masked: null,
                            })
                          }
                        >
                          <Pencil className="size-3.5" /> Editar credenciais
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={syncHotmartNow}
                        disabled={hotmartSyncing}
                      >
                        <RefreshCw className={hotmartSyncing ? "animate-spin" : ""} />
                        Atualizar pedidos vinculados
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    O webhook <strong className="text-fg">{sharedHotmart.name ?? "Hotmart"}</strong>{" "}
                    {sharedHotmart.hasApiCredentials
                      ? "e as credenciais da API oficial da Hotmart já estão ativos nesta conta. "
                      : "já está ativo nesta conta. "}
                    As vendas dos produtos, campanhas Meta e testes deste dashboard serão roteadas para cá automaticamente.
                  </p>
                  {sharedHotmart.secret_token && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app px-3 py-2">
                      <code className="truncate font-mono text-xs text-positive-bright">
                        {webhookUrl({
                          platform: "hotmart",
                          secret_token: sharedHotmart.secret_token,
                        })}
                      </code>
                      <CopyBtn
                        text={webhookUrl({
                          platform: "hotmart",
                          secret_token: sharedHotmart.secret_token,
                        })}
                        label="Copiar URL"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-line bg-app/60 p-8 text-center">
                  <ShoppingCart className="mx-auto mb-2 size-7 text-positive" />
                  <p className="text-sm font-medium text-fg">
                    Nenhum webhook cadastrado
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Clique em <strong>Adicionar Webhook</strong>, selecione <strong>Hotmart</strong> e preencha Client ID, Client Secret e Hottok.
                  </p>
                </div>
              )
            ) : (
              <div className="space-y-3">
                {webhooks.map((w) => (
                  <div
                    key={w.id}
                    className="rounded-xl border border-line bg-elevated/30 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Webhook className="size-4 text-positive" />
                        <span className="text-sm font-semibold text-fg">
                          {w.name}
                        </span>
                        <Badge tone="primary">{w.platform.toUpperCase()}</Badge>
                        <Badge tone={w.status==="active"?"positive":"neutral"}>{w.status==="active"?"Ativo":"Inativo"}</Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {w.platform==="hotmart" && <Button type="button" variant="secondary" size="sm" onClick={()=>{setTestWebhookId(w.id);setHubTab("testes");}}>Testar webhook</Button>}
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditWebhook(w)}
                        >
                          <Pencil className="size-3.5" /> Editar credenciais
                        </Button>
                        <button
                          type="button"
                          onClick={() => deleteItem("webhook", w.id)}
                          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-negative/10 hover:text-negative"
                          aria-label={`Remover ${w.name}`}
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app px-3 py-2">
                      <code className="truncate font-mono text-xs text-positive-bright">
                        {webhookUrl(w)}
                      </code>
                      <CopyBtn text={webhookUrl(w)} label="Copiar URL" />
                    </div>

                    <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-muted">
                      {w.client_id && (
                        <span>
                          Client ID: <code className="text-fg">{w.client_id}</code>
                        </span>
                      )}
                      {w.has_client_secret && (
                        <span>
                          Client Secret: <code className="text-fg">{w.client_secret_masked}</code>
                        </span>
                      )}
                      {w.has_hottok && (
                        <span>
                          Hottok: <code className="text-fg">{w.hottok_masked}</code>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(3)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button onClick={() => goToStep(5)}>
                Próximo Passo <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 5: Scripts */}
      {step === 5 && (
        <Card>
          <CardHeader
            title="Instalação de Scripts (Script V3 e Redirecionamento)"
            description="Cole este script no <head> da sua página de vendas para capturar e repassar as UTMs até o checkout."
          />
          <div className="space-y-4 p-5">
            <div className="flex items-start gap-2.5 rounded-xl border border-chart-amber/30 bg-chart-amber/10 p-3.5 text-xs text-chart-amber">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                <strong>Atenção:</strong> Avançar neste assistente não significa que o script já esteja instalado no seu site. Instale o código abaixo na sua página de vendas e confirme quando estiver ativo.
              </p>
            </div>

            <div>
              <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-muted">
                <Code2 className="size-3.5" /> Script V3 de Rastreamento e Redirecionamento
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app p-3">
                <code className="font-mono text-xs break-all text-positive-bright">
                  {scriptTag}
                </code>
                <CopyBtn text={scriptTag} />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
              <input
                type="checkbox"
                checked={scriptsInstalled}
                onChange={(e) => {
                  setScriptsInstalled(e.target.checked);
                  persistWizard({ scripts_installed: e.target.checked });
                }}
                className="size-4 accent-primary"
              />
              Confirmo que já instalei o script na minha página de vendas
            </label>

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(4)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button onClick={() => goToStep(6)}>
                Próximo Passo <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 6: UTMs */}
      {step === 6 && (
        <Card>
          <CardHeader
            title="Configurar UTMs nos Anúncios (Meta Ads)"
            description="Copie os parâmetros dinâmicos abaixo e cole no campo “Parâmetros de URL” de cada anúncio no Meta."
          />
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-app p-3.5">
              <code className="font-mono text-xs break-all text-positive-bright">
                {"utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}"}
              </code>
              <CopyBtn
                text={
                  "utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}"
                }
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
              <input
                type="checkbox"
                checked={utmsConfirmed}
                onChange={(e) => {
                  setUtmsConfirmed(e.target.checked);
                  persistWizard({ utms_confirmed: e.target.checked });
                }}
                className="size-4 accent-primary"
              />
              Já coloquei as UTMs nos meus anúncios
            </label>

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(5)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button
                disabled={!utmsConfirmed}
                onClick={() => goToStep(7)}
              >
                Próximo Passo <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 7: Diagnóstico */}
      {step === 7 && (
        <Card>
          <CardHeader
            title="Diagnóstico das UTMs e da Conta Meta"
            description="Verifique se a conta conectada já possui anúncios e vendas chegando com todos os parâmetros de UTM."
          />
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[240px] flex-1">
                <label htmlFor="diag-account" className="label">
                  Conta de Anúncios
                </label>
                <select
                  id="diag-account"
                  value={diagAccountId}
                  onChange={(e) => setDiagAccountId(e.target.value)}
                  className="input"
                >
                  <option value="">Selecione uma conta...</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} (ID {a.account_id})
                    </option>
                  ))}
                </select>
              </div>
              <Button
                onClick={runDiagnose}
                disabled={!diagAccountId || diagLoading}
              >
                {diagLoading ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RefreshCw />
                )}
                {diagResult ? "Repetir diagnóstico" : "Continuar"}
              </Button>
            </div>

            {diagResult && (
              <div className="space-y-4">
                <div
                  className={cn(
                    "rounded-xl border p-4 text-xs",
                    diagResult.status === "approved"
                      ? "border-positive/30 bg-positive/10 text-positive"
                      : diagResult.status === "warning"
                        ? "border-chart-amber/30 bg-chart-amber/10 text-chart-amber"
                        : "border-negative/30 bg-negative/10 text-negative",
                  )}
                >
                  <p className="text-sm font-semibold">
                    {diagResult.status === "approved"
                      ? "Configuração aprovada!"
                      : diagResult.status === "warning"
                        ? "Aviso de configuração"
                        : "Configuração incorreta"}
                  </p>
                  <p className="mt-1 opacity-90">
                    Verificados {diagResult.checkedAds} anúncio(s)
                    {diagResult.metaLiveChecked ? " (inspeção ao vivo no Meta Ads)" : ""} e{" "}
                    {diagResult.checkedOrders} pedido(s) deste dashboard.
                  </p>
                  {diagResult.issues.length > 0 && (
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {diagResult.issues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {diagResult.orderSummary && (
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div className="rounded-lg border border-line bg-app px-3.5 py-2.5">
                      <p className="text-[11px] text-muted">Testes de funil validados</p>
                      <p className="mt-0.5 font-mono text-base font-semibold text-fg">
                        {diagResult.orderSummary.syntheticTestOrdersCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-app px-3.5 py-2.5">
                      <p className="text-[11px] text-muted">Pedidos reais com UTM</p>
                      <p className="mt-0.5 font-mono text-base font-semibold text-positive">
                        {diagResult.orderSummary.realWithFullUtmsCount}
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-app px-3.5 py-2.5">
                      <p className="text-[11px] text-muted">Pedidos reais sem UTM</p>
                      <p
                        className={cn(
                          "mt-0.5 font-mono text-base font-semibold",
                          diagResult.orderSummary.realMissingUtmsCount > 0
                            ? "text-chart-amber"
                            : "text-fg",
                        )}
                      >
                        {diagResult.orderSummary.realMissingUtmsCount}
                      </p>
                      {diagResult.orderSummary.emptyOriginFromHotmartCount > 0 && (
                        <p className="mt-0.5 text-[10px] text-muted">
                          {diagResult.orderSummary.emptyOriginFromHotmartCount} vieram da Hotmart sem sck/xcod
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {diagResult.adAudits && diagResult.adAudits.length > 0 && (
                  <div className="overflow-hidden rounded-xl border border-line bg-app">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
                      <p className="text-xs font-semibold text-fg">
                        Inspeção ao vivo dos anúncios no Meta Ads ({diagResult.adAudits.length})
                      </p>
                      <span className="text-[11px] text-muted">
                        Parâmetros de URL (url_tags) por anúncio
                      </span>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-line text-[11px] text-muted">
                            <th className="px-3 py-2 font-medium">Anúncio / Campanha</th>
                            <th className="px-3 py-2 font-medium">Status Meta</th>
                            <th className="px-3 py-2 font-medium">Destino</th>
                            <th className="px-3 py-2 font-medium">UTMs</th>
                            <th className="px-3 py-2 font-medium">Diagnóstico</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {diagResult.adAudits.map((ad) => (
                            <tr key={ad.adId} className="align-top">
                              <td className="px-3 py-2.5">
                                <p className="font-medium text-fg">{ad.adName}</p>
                                {ad.campaignName && (
                                  <p className="text-[11px] text-muted">{ad.campaignName}</p>
                                )}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <Badge
                                  tone={ad.effectiveStatus === "ACTIVE" ? "primary" : "neutral"}
                                >
                                  {ad.effectiveStatus === "ACTIVE"
                                    ? "ATIVO"
                                    : `${ad.effectiveStatus}${ad.hadDelivery ? " · teve entrega" : ""}`}
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 font-mono text-[11px] text-muted">
                                {ad.destinationHost ?? "Link não exposto"}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                <Badge
                                  tone={
                                    ad.status === "ok"
                                      ? "positive"
                                      : ad.status === "warning"
                                        ? "warning"
                                        : "negative"
                                  }
                                >
                                  {ad.status === "ok"
                                    ? "UTMs OK"
                                    : ad.status === "warning"
                                      ? "Atenção"
                                      : ad.hasLeadingQuestionMarkInTags
                                        ? "Erro no '?'"
                                        : ad.hasSingleBraceMacroTypo
                                          ? "Macro inválida"
                                          : "Sem UTMs"}
                                </Badge>
                              </td>
                              <td className="px-3 py-2.5 text-[11px] text-fg">
                                {ad.diagnosisPtBr}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {diagResult.adAudits?.some((ad) => ad.status !== "ok") && (
                  <div className="space-y-2 rounded-xl border border-line bg-app p-4 text-xs">
                    <p className="font-medium text-fg">
                      Correção rápida no Gerenciador de Anúncios (Meta Ads)
                    </p>
                    <p className="text-[11px] text-muted">
                      Cole no campo &ldquo;Parâmetros de URL&rdquo; de cada anúncio listado acima (sem &ldquo;?&rdquo; no início) e publique a alteração no Gerenciador de Anúncios.
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card p-3">
                      <code className="font-mono text-[11px] break-all text-positive-bright">
                        {META_UTM_TEMPLATE}
                      </code>
                      <CopyBtn text={META_UTM_TEMPLATE} label="Copiar UTMs" />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(6)}>
                <ArrowLeft /> Voltar
              </Button>
              <Button onClick={() => goToStep(8)}>
                Próximo Passo <ArrowRight />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ETAPA 8: Pixels do Facebook */}
      {step === 8 && (
        <div className="space-y-4">
          <PixelPanel
            pixels={pixels}
            dashboardId={current?.id ?? null}
            origin={origin}
            onReload={loadAll}
            metaAccounts={metaAccounts}
          onTestCapi={id=>{setTestPixelId(id);setHubTab("testes");}}
          />
          <div className="card flex items-center justify-between p-4">
            <Button variant="secondary" onClick={() => goToStep(7)}>
              <ArrowLeft /> Voltar
            </Button>
            <Button onClick={() => setHubTab("testes")}>
              <FlaskConical /> Ir para os testes de integração
            </Button>
          </div>
        </div>
      )}
      </>
      )}

      {/* MODAL: Conectar Meta Ads (Idêntico ao fluxo Multi-login / Navegador atual) */}
      {metaModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card relative w-full max-w-md animate-pop-in overflow-hidden p-6">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold text-fg">
                <LogoMark className="size-6" />
                rrbfy
              </span>
              <button
                type="button"
                onClick={() => setMetaModalOpen(false)}
                aria-label="Fechar"
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="mt-5 text-center">
              <h2 className="text-xl font-semibold text-fg">Conectar Meta Ads</h2>
              <p className="mt-1.5 text-xs text-muted">
                Escolha como deseja conectar sua conta Meta Ads
              </p>
            </div>

            <div className="mt-6 space-y-4">
              {/* Botão 1: Continuar neste navegador */}
              <div>
                <button
                  type="button"
                  disabled={oauthLoading}
                  onClick={() => {
                    if (oauthUrl) {
                      window.open(oauthUrl, "_blank", "noopener,noreferrer");
                    } else {
                      setOauthError(
                        "Para gerar o link OAuth do Facebook, configure META_APP_ID e META_APP_SECRET na Vercel (ou use a conexão manual abaixo).",
                      );
                    }
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white transition-colors hover:bg-primary-hover disabled:opacity-60"
                >
                  {oauthLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ExternalLink className="size-4" />
                  )}
                  Continuar neste navegador
                </button>
                <p className="mt-1.5 text-center text-[11px] text-muted">
                  Conecte sua conta Meta Ads diretamente neste navegador
                </p>
              </div>

              {/* Botão 2: Copiar link para navegador multilogin */}
              <div>
                <button
                  type="button"
                  onClick={async () => {
                    if (oauthUrl) {
                      await navigator.clipboard.writeText(oauthUrl);
                      setOauthCopied(true);
                      setTimeout(() => setOauthCopied(false), 2000);
                    } else {
                      setOauthError(
                        "Para gerar o link OAuth do Facebook, configure META_APP_ID e META_APP_SECRET na Vercel (ou use a conexão manual abaixo).",
                      );
                    }
                  }}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-line bg-[#080B12] px-4 text-sm font-medium text-fg transition-colors hover:bg-elevated"
                >
                  {oauthCopied ? (
                    <Check className="size-4 text-positive" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  {oauthCopied
                    ? "Link copiado!"
                    : "Copiar link para navegador multilogin"}
                </button>
                <p className="mt-1.5 text-center text-[11px] text-muted">
                  Gere um link para conectar em outro navegador ou compartilhar com colaboradores
                </p>
              </div>

              <p className="text-center text-[11px] text-muted">
                Este link ficará disponível por 30 minutos
              </p>

              {oauthError && (
                <div className="rounded-lg border border-chart-amber/30 bg-chart-amber/10 px-3 py-2.5 text-xs text-chart-amber">
                  {oauthError}
                </div>
              )}

              {/* Conexão manual alternativa */}
              <div className="border-t border-line pt-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowManualToken((v) => !v)}
                  className="text-xs text-muted underline-offset-4 hover:text-fg hover:underline"
                >
                  {showManualToken
                    ? "Ocultar conexão manual"
                    : "Ou conectar manualmente via Token do Sistema"}
                </button>
              </div>

              {showManualToken && (
                <div className="space-y-3 rounded-xl border border-line bg-app/70 p-4">
                  <div>
                    <label className="label">
                      Token de Acesso (Meta / Business Manager — permissão ads_read)
                    </label>
                    <input
                      name="meta_system_token"
                      type="password"
                      autoComplete="new-password"
                      className="input"
                      placeholder="Cole o token e busque todas as contas automaticamente"
                      value={manualAccToken}
                      onChange={(e) => setManualAccToken(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={saveManualAccount} disabled={saving}>
                      {saving && <Loader2 className="animate-spin" />}
                      Buscar minhas contas automaticamente
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Adicionar Webhook (Hotmart / Kiwify / Cakto / Kirvano / MP) */}
      {whModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card w-full max-w-lg animate-pop-in overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-base font-semibold text-fg">
                {editingWebhookId ? "Editar credenciais do Webhook" : "Adicionar Webhook"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setWhModalOpen(false);
                  setEditingWebhookId(null);
                }}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            {createdWebhook ? (
              <div className="space-y-4 p-5 text-xs">
                <div className="flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 px-3 py-2.5 text-positive">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>Webhook criado! Cadastre a URL Padrão abaixo na plataforma.</span>
                </div>

                <div>
                  <p className="mb-1.5 font-medium text-fg">URL Padrão gerada:</p>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-app p-2.5">
                    <code className="truncate font-mono text-positive-bright">
                      {webhookUrl(createdWebhook)}
                    </code>
                    <CopyBtn text={webhookUrl(createdWebhook)} />
                  </div>
                </div>

                {createdWebhook.platform === "hotmart" && (
                  <ol className="list-decimal space-y-1.5 pl-4 leading-relaxed text-muted">
                    <li>No painel da Hotmart, vá em <strong className="text-fg">Webhook (API e notificações) → Minhas configurações → Cadastrar Webhook</strong>.</li>
                    <li>Selecione o produto da sua oferta, cole a <strong className="text-fg">URL Padrão</strong> acima e escolha a versão <strong className="text-fg">2.0.0 (Recomendado)</strong>.</li>
                    <li>Em Eventos para enviar, clique em <strong className="text-fg">Selecionar todos</strong> (~16 eventos), aceite os termos e clique em <strong className="text-fg">Salvar</strong>.</li>
                  </ol>
                )}

                <div className="flex justify-end border-t border-line pt-3">
                  <Button
                    onClick={() => {
                      setWhModalOpen(false);
                      setEditingWebhookId(null);
                    }}
                  >
                    Finalizar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 p-5">
                {editingWebhookId ? (
                  <div className="flex items-center justify-between rounded-lg border border-line bg-elevated/40 px-3 py-2 text-xs">
                    <span className="text-muted">Plataforma</span>
                    <Badge tone="primary">{whPlatform.toUpperCase()}</Badge>
                  </div>
                ) : (
                  <div>
                    <label className="label">Plataforma</label>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {CHECKOUT_PLATFORMS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setWhPlatform(p.id);
                            setWhName(p.label);
                          }}
                          className={cn(
                            "rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors",
                            whPlatform === p.id
                              ? "border-primary bg-primary/15 text-fg"
                              : "border-line bg-elevated/40 text-muted hover:text-fg",
                          )}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  <label className="label">Nome</label>
                  <input
                    className="input"
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="Ex.: Hotmart"
                  />
                </div>

                {whPlatform === "hotmart" && (
                  <>
                    <div>
                      <label className="label">
                        Client ID{" "}
                        <span className="font-normal text-muted">
                          (Opcional — apenas para histórico via API Hotmart de Produção)
                        </span>
                      </label>
                      <input
                        className="input"
                        value={whClientId}
                        onChange={(e) => setWhClientId(e.target.value)}
                        placeholder="Cole o Client ID de Produção (API Hotmart)"
                      />
                    </div>
                    <div>
                      <label className="label">
                        Client Secret{" "}
                        <span className="font-normal text-muted">
                          {editingWebhookId
                            ? "(opcional — deixe vazio para manter atual ou cole o Basic)"
                            : "(opcional — ou cole o Basic da API Hotmart)"}
                        </span>
                      </label>
                      <input
                        type="password"
                        className="input"
                        value={whClientSecret}
                        onChange={(e) => setWhClientSecret(e.target.value)}
                        placeholder={
                          editingWebhookId
                            ? "Deixe vazio para manter o Client Secret atual"
                            : "Cole o Client Secret ou o token Basic (será mascarado)"
                        }
                      />
                    </div>
                    <div>
                      <label className="label">
                        Token / Hottok (Webhook → Autenticação → Hottok de verificação)
                        {editingWebhookId && (
                          <span className="ml-1 font-normal text-muted">
                            (deixe vazio para manter atual)
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        className="input"
                        value={whHottok}
                        onChange={(e) => setWhHottok(e.target.value)}
                        placeholder={
                          editingWebhookId
                            ? "Deixe vazio para manter o Hottok atual"
                            : "Cole o Hottok"
                        }
                      />
                    </div>
                  </>
                )}

                {whError && (
                  <p className="rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-xs text-negative">
                    {whError}
                  </p>
                )}

                <div className="flex justify-end gap-2 border-t border-line pt-3">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setWhModalOpen(false);
                      setEditingWebhookId(null);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button onClick={saveWebhook} disabled={saving}>
                    <Link2 /> {editingWebhookId ? "Salvar credenciais" : "Adicionar Webhook"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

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
  Link2,
  Loader2,
  Megaphone,
  Plus,
  RefreshCw,
  ShieldCheck,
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
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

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

type PixelItem = {
  id: string;
  name: string;
  pixel_id: string;
  platform: string;
  product_name: string | null;
  status: string;
  has_access_token: boolean;
  access_token_masked: string | null;
  test_event_code: string | null;
  delivery_method: "browser" | "server" | "both";
  domain_verified: boolean;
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const origin = useOrigin();

  const [step, setStep] = useState(1);
  const [adPlatforms, setAdPlatforms] = useState<string[]>(["meta"]);
  const [strategies, setStrategies] = useState<string[]>(["Página de Vendas"]);
  const [scriptsInstalled, setScriptsInstalled] = useState(false);
  const [utmsConfirmed, setUtmsConfirmed] = useState(false);

  const [accounts, setAccounts] = useState<AdAccountItem[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [pixels, setPixels] = useState<PixelItem[]>([]);

  // Modal Meta OAuth / Multi-login
  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthCopied, setOauthCopied] = useState(false);
  const [showManualToken, setShowManualToken] = useState(false);
  const [manualAccId, setManualAccId] = useState("");
  const [manualAccName, setManualAccName] = useState("");
  const [manualAccToken, setManualAccToken] = useState("");
  const [manualAccProfile, setManualAccProfile] = useState("");

  // Modal Webhook Hotmart / Checkout
  const [whModalOpen, setWhModalOpen] = useState(false);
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
  } | null>(null);

  // Pixel
  const [pxName, setPxName] = useState("");
  const [pxId, setPxId] = useState("");
  const [pxProduct, setPxProduct] = useState("");
  const [pxToken, setPxToken] = useState("");
  const [pxTestCode, setPxTestCode] = useState("");
  const [pxMethod, setPxMethod] = useState<"browser" | "server" | "both">("both");
  const [pxDomainVerified, setPxDomainVerified] = useState(false);
  const [pxError, setPxError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/integrations", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        accounts?: AdAccountItem[];
        webhooks?: WebhookItem[];
        pixels?: PixelItem[];
        dashboards?: DashboardWizardRow[];
      };
      if (json.ok) {
        setAccounts(json.accounts ?? []);
        setWebhooks(json.webhooks ?? []);
        setPixels(json.pixels ?? []);

        const dash =
          (json.dashboards ?? []).find((d) => d.id === current?.id) ??
          (json.dashboards ?? [])[0];
        if (dash) {
          setStep(dash.wizard_step || 1);
          if (dash.ad_platforms?.length) setAdPlatforms(dash.ad_platforms);
          if (dash.strategies?.length) setStrategies(dash.strategies);
          setScriptsInstalled(Boolean(dash.scripts_installed));
          setUtmsConfirmed(Boolean(dash.utms_confirmed));
        }

        const firstSelected = (json.accounts ?? []).find((a) => a.selected);
        if (firstSelected) setDiagAccountId(firstSelected.id);
      }
    } finally {
      setLoading(false);
    }
  }, [current?.id]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/integrations", { cache: "no-store" })
      .then((res) => res.json())
      .then(
        (json: {
          ok?: boolean;
          accounts?: AdAccountItem[];
          webhooks?: WebhookItem[];
          pixels?: PixelItem[];
          dashboards?: DashboardWizardRow[];
        }) => {
          if (cancelled) return;
          if (json.ok) {
            setAccounts(json.accounts ?? []);
            setWebhooks(json.webhooks ?? []);
            setPixels(json.pixels ?? []);

            const dash =
              (json.dashboards ?? []).find((d) => d.id === current?.id) ??
              (json.dashboards ?? [])[0];
            if (dash) {
              setStep(dash.wizard_step || 1);
              if (dash.ad_platforms?.length) setAdPlatforms(dash.ad_platforms);
              if (dash.strategies?.length) setStrategies(dash.strategies);
              setScriptsInstalled(Boolean(dash.scripts_installed));
              setUtmsConfirmed(Boolean(dash.utms_confirmed));
            }

            const firstSelected = (json.accounts ?? []).find((a) => a.selected);
            if (firstSelected) setDiagAccountId(firstSelected.id);
          }
          setLoading(false);
        },
      )
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    const onFocus = () => {
      void loadAll();
    };
    window.addEventListener("focus", onFocus);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, [current?.id, loadAll]);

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
    setSaving(true);
    setOauthError(null);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_ad_account",
        account_id: manualAccId,
        name: manualAccName,
        access_token: manualAccToken,
        profile_name: manualAccProfile,
        dashboard_id: current?.id ?? null,
      }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    setSaving(false);
    if (!res.ok || !json.ok) {
      setOauthError(json.error ?? "Erro ao salvar conta.");
      return;
    }
    setManualAccId("");
    setManualAccName("");
    setManualAccToken("");
    setMetaModalOpen(false);
    await loadAll();
  }

  async function toggleSelectAccount(acc: AdAccountItem) {
    setAccounts((prev) =>
      prev.map((a) => (a.id === acc.id ? { ...a, selected: !acc.selected } : a)),
    );
    await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "select_ad_account",
        id: acc.id,
        selected: !acc.selected,
      }),
    });
  }

  async function toggleAllAccounts(groupAccounts: AdAccountItem[], selected: boolean) {
    const ids = groupAccounts.map((a) => a.id);
    setAccounts((prev) =>
      prev.map((a) => (ids.includes(a.id) ? { ...a, selected } : a)),
    );
    await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "select_all_accounts",
        ids,
        selected,
      }),
    });
  }

  async function saveWebhook() {
    setWhError(null);
    setSaving(true);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_webhook",
        platform: whPlatform,
        name: whName,
        client_id: whClientId,
        client_secret: whClientSecret,
        hottok: whHottok,
        dashboard_id: current?.id ?? null,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      webhook?: WebhookItem;
    };
    setSaving(false);
    if (!res.ok || !json.ok || !json.webhook) {
      setWhError(json.error ?? "Erro ao criar webhook.");
      return;
    }
    setCreatedWebhook(json.webhook);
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
    };
    setDiagLoading(false);
    if (json.ok && json.status) {
      setDiagResult({
        status: json.status,
        issues: json.issues ?? [],
        checkedAds: json.checkedAds ?? 0,
        checkedOrders: json.checkedOrders ?? 0,
      });
    }
  }

  async function savePixel() {
    setPxError(null);
    setSaving(true);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create_pixel",
        name: pxName,
        pixel_id: pxId,
        product_name: pxProduct,
        access_token: pxToken,
        test_event_code: pxTestCode,
        delivery_method: pxMethod,
        domain_verified: pxDomainVerified,
        dashboard_id: current?.id ?? null,
      }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    setSaving(false);
    if (!res.ok || !json.ok) {
      setPxError(json.error ?? "Erro ao salvar Pixel.");
      return;
    }
    setPxName("");
    setPxId("");
    setPxProduct("");
    setPxToken("");
    setPxTestCode("");
    await loadAll();
  }

  async function deleteItem(type: "webhook" | "pixel" | "account", id: string) {
    await fetch(`/api/integrations?type=${type}&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await loadAll();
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
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={loadAll}>
                  <RefreshCw /> Atualizar
                </Button>
                <Button size="sm" onClick={openMetaModal}>
                  <Plus /> Adicionar perfil
                </Button>
              </div>
            }
          />
          <div className="space-y-5 p-5">
            {accounts.length === 0 ? (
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
              <div className="space-y-4">
                <p className="text-xs font-medium text-muted">
                  Escolha suas contas de anúncio da Meta:
                </p>
                {Object.entries(
                  accounts.reduce<Record<string, AdAccountItem[]>>((acc, item) => {
                    const group = item.profile_name || "Perfil Meta Conectado";
                    if (!acc[group]) acc[group] = [];
                    acc[group].push(item);
                    return acc;
                  }, {}),
                ).map(([profileName, groupAccounts]) => {
                  const allSelected =
                    groupAccounts.length > 0 &&
                    groupAccounts.every((a) => a.selected);
                  return (
                    <div
                      key={profileName}
                      className="overflow-hidden rounded-xl border border-line bg-elevated/25"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-elevated/50 px-4 py-3">
                        <span className="text-sm font-semibold text-fg">
                          {profileName}{" "}
                          <span className="metric text-xs font-normal text-muted">
                            ({groupAccounts.length})
                          </span>
                        </span>
                        <div className="flex items-center gap-2.5">
                          <span className="text-xs text-muted">Ativar todas:</span>
                          <Switch
                            label={`Ativar todas as contas de ${profileName}`}
                            checked={allSelected}
                            onCheckedChange={(checked) =>
                              toggleAllAccounts(groupAccounts, checked)
                            }
                          />
                        </div>
                      </div>

                      <div className="divide-y divide-line">
                        {groupAccounts.map((acc) => (
                          <div
                            key={acc.id}
                            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-elevated/30"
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
                            <div className="flex items-center gap-3">
                              <Switch
                                label={`Selecionar conta ${acc.name}`}
                                checked={acc.selected}
                                onCheckedChange={() => toggleSelectAccount(acc)}
                              />
                              <button
                                type="button"
                                onClick={() => deleteItem("account", acc.id)}
                                aria-label={`Remover ${acc.name}`}
                                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-negative/10 hover:text-negative"
                              >
                                <Trash2 className="size-4" />
                              </button>
                            </div>
                          </div>
                        ))}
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
              <Button
                size="sm"
                onClick={() => {
                  setCreatedWebhook(null);
                  setWhError(null);
                  setWhModalOpen(true);
                }}
              >
                <Plus /> Adicionar Webhook
              </Button>
            }
          />
          <div className="space-y-4 p-5">
            {webhooks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line bg-app/60 p-8 text-center">
                <ShoppingCart className="mx-auto mb-2 size-7 text-positive" />
                <p className="text-sm font-medium text-fg">
                  Nenhum webhook cadastrado
                </p>
                <p className="mt-1 text-xs text-muted">
                  Clique em <strong>Adicionar Webhook</strong>, selecione <strong>Hotmart</strong> e preencha Client ID, Client Secret e Hottok.
                </p>
              </div>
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
                        <Badge tone="positive">Ativo</Badge>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteItem("webhook", w.id)}
                        className="grid size-8 place-items-center rounded-lg text-muted hover:bg-negative/10 hover:text-negative"
                        aria-label={`Remover ${w.name}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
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
                  Verificados {diagResult.checkedAds} registro(s) de anúncios e{" "}
                  {diagResult.checkedOrders} pedido(s).
                </p>
                {diagResult.issues.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    {diagResult.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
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
        <Card>
          <CardHeader
            title="Pixels do Facebook (Browser + API de Conversões)"
            description="Informe os dados reais do seu Pixel. Nenhum valor é preenchido automaticamente."
          />
          <div className="space-y-5 p-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="label">Nome do Pixel</label>
                <input
                  className="input"
                  placeholder="Ex.: Pixel Principal"
                  value={pxName}
                  onChange={(e) => setPxName(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Pixel ID</label>
                <input
                  className="input metric"
                  placeholder="Informe o ID real do Pixel"
                  value={pxId}
                  onChange={(e) => setPxId(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Produto (opcional)</label>
                <input
                  className="input"
                  placeholder="Global se vazio"
                  value={pxProduct}
                  onChange={(e) => setPxProduct(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Token API de Conversões (CAPI)</label>
                <input
                  type="password"
                  className="input"
                  placeholder="Cole o token CAPI"
                  value={pxToken}
                  onChange={(e) => setPxToken(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Código de Evento de Teste (opcional)</label>
                <input
                  className="input"
                  placeholder="Ex.: TEST12345"
                  value={pxTestCode}
                  onChange={(e) => setPxTestCode(e.target.value)}
                />
              </div>
              <div>
                <label className="label">Método de envio</label>
                <select
                  className="input"
                  value={pxMethod}
                  onChange={(e) =>
                    setPxMethod(e.target.value as "browser" | "server" | "both")
                  }
                >
                  <option value="both">Navegador + Servidor (CAPI)</option>
                  <option value="server">Somente Servidor (CAPI)</option>
                  <option value="browser">Somente Navegador</option>
                </select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={pxDomainVerified}
                onChange={(e) => setPxDomainVerified(e.target.checked)}
                className="size-4 accent-primary"
              />
              Domínio já verificado no Gerenciador de Negócios da Meta
            </label>

            {pxError && (
              <p className="rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-xs text-negative">
                {pxError}
              </p>
            )}

            <div className="flex justify-end">
              <Button onClick={savePixel} disabled={saving}>
                <Plus /> Adicionar Pixel
              </Button>
            </div>

            {pixels.length > 0 && (
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {pixels.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-3 bg-elevated/30 px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="text-sm font-medium text-fg">
                        {p.name}{" "}
                        <span className="metric text-xs text-muted">
                          (ID {p.pixel_id})
                        </span>
                      </p>
                      <p className="text-muted">
                        Método: {p.delivery_method} · CAPI:{" "}
                        {p.has_access_token ? p.access_token_masked : "Não configurado"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={p.domain_verified ? "positive" : "warning"}>
                        {p.domain_verified ? "Domínio verificado" : "Domínio pendente"}
                      </Badge>
                      <button
                        type="button"
                        onClick={() => deleteItem("pixel", p.id)}
                        className="grid size-8 place-items-center rounded-lg text-muted hover:bg-negative/10 hover:text-negative"
                        aria-label={`Remover ${p.name}`}
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-line pt-4">
              <Button variant="secondary" onClick={() => goToStep(7)}>
                <ArrowLeft /> Voltar
              </Button>
              <Badge tone="positive">
                <ShieldCheck className="size-3.5" /> Fluxo de configuração completo
              </Badge>
            </div>
          </div>
        </Card>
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
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">Nome da Conta</label>
                      <input
                        className="input"
                        placeholder="Ex.: ALICATE AMPERÍMETRO"
                        value={manualAccName}
                        onChange={(e) => setManualAccName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">ID da Conta (sem act_)</label>
                      <input
                        className="input metric"
                        placeholder="Ex.: 1234567890"
                        value={manualAccId}
                        onChange={(e) => setManualAccId(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">Nome do Perfil (opcional)</label>
                      <input
                        className="input"
                        placeholder="Ex.: Thierry Serafim"
                        value={manualAccProfile}
                        onChange={(e) => setManualAccProfile(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">Token de Acesso (ads_read)</label>
                      <input
                        type="password"
                        className="input"
                        placeholder="Cole o token"
                        value={manualAccToken}
                        onChange={(e) => setManualAccToken(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={saveManualAccount} disabled={saving}>
                      Salvar Conta Meta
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
              <h2 className="text-base font-semibold text-fg">Adicionar Webhook</h2>
              <button
                type="button"
                onClick={() => setWhModalOpen(false)}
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
                  <Button onClick={() => setWhModalOpen(false)}>Finalizar</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 p-5">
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
                        Client ID (Produtos → Ferramentas → Credenciais Hotmart → API Hotmart)
                      </label>
                      <input
                        className="input"
                        value={whClientId}
                        onChange={(e) => setWhClientId(e.target.value)}
                        placeholder="Cole o Client ID da Hotmart"
                      />
                    </div>
                    <div>
                      <label className="label">Client Secret</label>
                      <input
                        type="password"
                        className="input"
                        value={whClientSecret}
                        onChange={(e) => setWhClientSecret(e.target.value)}
                        placeholder="Cole o Client Secret (será mascarado)"
                      />
                    </div>
                    <div>
                      <label className="label">
                        Token / Hottok (Webhook → Autenticação → Hottok de verificação)
                      </label>
                      <input
                        type="password"
                        className="input"
                        value={whHottok}
                        onChange={(e) => setWhHottok(e.target.value)}
                        placeholder="Cole o Hottok"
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
                  <Button variant="secondary" onClick={() => setWhModalOpen(false)}>
                    Cancelar
                  </Button>
                  <Button onClick={saveWebhook} disabled={saving}>
                    <Link2 /> Adicionar Webhook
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

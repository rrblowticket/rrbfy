"use client";

import { useState } from "react";
import type { PixelConnectionResult, PixelConnectionStatus } from "@/lib/meta/pixel-connection";
import {
  CONNECTION_STATUS_LABELS,
  type PixelConnectionStatus as OperationalPixelStatus,
} from "@/lib/tracking/pixel-status";
import {
  Activity,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export type PixelConfigItem = {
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
  dashboard_id?: string | null;
  nickname?: string | null;
  lead_enabled?: boolean;
  lead_rule_type?: string;
  lead_rule_value?: string | null;
  atc_enabled?: boolean;
  atc_rule_type?: string;
  atc_rule_value?: string | null;
  ic_enabled?: boolean;
  ic_rule_type?: string;
  ic_button_text?: string;
  purchase_send_mode?: string;
  purchase_value_mode?: string;
  allowed_domains?: string[];
  validated_pixel_ids?: string[];
  pixel_credentials_meta?: Array<{
    pixel_id: string;
    has_token: boolean;
    token_masked: string | null;
  }>;
  ad_account_id?: string | null;
  connection_status?: OperationalPixelStatus;
  capi_delivery?: {status:string; accepted:number; total:number; lastAcceptedAt:string|null} | null;
  is_dedicated_test?: boolean;
  last_validated_at?: string | null;
  last_activity_at?: string | null;
};

type EventMonitorPayload = {
  ok: boolean;
  migrationPending?: boolean;
  logsAvailable?: boolean;
  pixel?: {
    id: string;
    name: string;
    pixel_id: string;
    dashboard_name: string;
    status: string;
    delivery_method: string;
    allowed_domains: string[];
    has_access_token: boolean;
    has_legacy_test_code: boolean;
    is_dedicated_test: boolean;
    connection_status: OperationalPixelStatus;
    last_validated_at: string | null;
    last_activity_at: string | null;
  };
  stages?: {
    scriptLoaded: boolean;
    eventCaptured: boolean;
    deliveredToRrbfy: boolean;
    acceptedByMeta: boolean;
    deduplicationVerified: boolean;
  };
  counts?: {
    total: number;
    accepted: number;
    rejected: number;
    duplicates: number;
    dedupPairs: number;
  };
  events?: Array<{
    id: string;
    pixel_id: string;
    event_name: string;
    event_id: string;
    channel: "browser" | "server";
    delivery_status: string;
    is_test: boolean;
    source_domain: string | null;
    http_status: number | null;
    events_received: number | null;
    meta_error_code: number | null;
    diagnostic_note: string | null;
    deduplicationPaired: boolean;
    possibleDuplicate: boolean;
    created_at: string;
  }>;
  error?: string;
};

const connectionLabels: Record<PixelConnectionStatus, string> = {
  readable: "Acesso de leitura confirmado",
  invalid_id: "ID de pixel inválido",
  missing_token: "Token não configurado",
  auth_rejected: "Autenticação rejeitada pela Meta",
  access_unconfirmed: "Acesso de leitura não confirmado (pode ser um token somente de envio)",
  rate_limited: "Limite de requisições atingido",
  unavailable: "Conexão indisponível ou resposta inconclusiva",
};

function operationalTone(
  status: OperationalPixelStatus | string | undefined,
): "positive" | "negative" | "warning" | "neutral" | "primary" {
  if (status === "validated") return "positive";
  if (status === "script_installed") return "primary";
  if (status === "invalid_token") return "negative";
  if (status === "incomplete" || status === "pending") return "warning";
  return "neutral";
}

function deliveryModeLabel(mode: string): string {
  if (mode === "browser") return "Somente Navegador";
  if (mode === "server") return "Somente Servidor (CAPI)";
  return "Navegador + Servidor (CAPI)";
}

function eventStatusLabel(st: string): string {
  if (st === "accepted") return "Aceito Meta";
  if (st === "rejected") return "Rejeitado";
  if (st === "duplicate") return "Duplicidade";
  if (st === "ambiguous_blocked") return "Bloq. ambíguo";
  if (st === "rate_limited") return "Rate limit";
  if (st === "captured") return "Capturado Nav.";
  if (st === "received") return "Recebido RRBFY";
  return "Indisponível";
}

function PixelConnectionCheck({ id }: { id: string }) {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<PixelConnectionResult[] | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [error, setError] = useState("");

  async function run() {
    setLoading(true);
    setError("");
    setResults(null);
    setCheckedAt("");
    try {
      const res = await fetch("/api/integrations/pixel-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        results?: PixelConnectionResult[];
        checkedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !Array.isArray(data.results)) {
        setError(data.error || "Não foi possível realizar o diagnóstico.");
        return;
      }
      setResults(data.results);
      setCheckedAt(data.checkedAt || "");
    } catch {
      setError("Falha de comunicação. Tente novamente mais tarde.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={run}>
        {loading ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
        {loading ? "Verificando..." : "Testar permissão de leitura"}
      </Button>
      <div aria-live="polite" className="space-y-2 text-xs">
        {error && <p className="text-negative">{error}</p>}
        {results && (
          <div className="space-y-2 rounded-lg border border-line bg-app/60 p-3">
            {results.map((r) => (
              <div key={r.pixelId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-fg">Pixel {r.pixelId}</span>
                <span className={r.status === "readable" ? "text-positive" : "text-muted"}>
                  {connectionLabels[r.status]}
                  {r.httpStatus ? ` · HTTP ${r.httpStatus}` : ""}
                  {r.metaCode !== undefined ? ` · código ${r.metaCode}` : ""}
                </span>
              </div>
            ))}
            {checkedAt && (
              <p className="text-muted">
                Verificado em: {new Date(checkedAt).toLocaleString("pt-BR")}
              </p>
            )}
            <p className="text-muted">
              Diagnóstico de leitura. Para enviar eventos de teste CAPI ou testar a página
              real, use <strong>Integrações &gt; Testes &gt; 2. Testar conexão do Pixel Meta</strong>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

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
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="text-positive" /> : <Copy />}
      {copied ? "Copiado" : label}
    </Button>
  );
}

export function PixelPanel({
  pixels,
  dashboardId,
  origin,
  onReload,
  metaAccounts = [],
  onTestCapi,
}: {
  pixels: PixelConfigItem[];
  dashboardId: string | null;
  origin: string;
  onReload: () => Promise<void>;
  onTestCapi?: (id:string) => void;
  metaAccounts?: Array<{
    id: string;
    account_id: string;
    name: string;
    business_name?: string | null;
    profile_name?: string | null;
    selected?: boolean;
  }>;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingPixelId, setEditingPixelId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drawer form state
  const [name, setName] = useState("");
  const [metaPixels, setMetaPixels] = useState<
    { pixelId: string; token: string; nickname: string }[]
  >([]);
  const [pixelInput, setPixelInput] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [nicknameInput, setNicknameInput] = useState("");
  const [adAccountId, setAdAccountId] = useState("");
  const [allowedDomainsInput, setAllowedDomainsInput] = useState("");
  const [pixelStatus, setPixelStatus] = useState<"active" | "inactive">("active");
  const [clearLegacyTestCode, setClearLegacyTestCode] = useState(false);

  const [leadEnabled, setLeadEnabled] = useState(false);
  const [leadRuleType, setLeadRuleType] = useState("form_submit");
  const [leadRuleValue, setLeadRuleValue] = useState("");
  const [atcEnabled, setAtcEnabled] = useState(false);
  const [atcRuleType, setAtcRuleType] = useState("css_selector");
  const [atcRuleValue, setAtcRuleValue] = useState("");
  const [icEnabled, setIcEnabled] = useState(true);
  const [icRuleType, setIcRuleType] = useState("contains_text");
  const [icButtonTexts, setIcButtonTexts] = useState<string[]>(["QUERO APROVEITAR"]);
  const [icButtonDraft, setIcButtonDraft] = useState("");
  const [purchaseSendMode, setPurchaseSendMode] = useState("approved_only");
  const [purchaseValueMode, setPurchaseValueMode] = useState("sale_value");
  const [productName, setProductName] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"browser" | "server" | "both">("both");

  // Generated Pixel Script modal
  const [createdPixelId, setCreatedPixelId] = useState<string | null>(null);

  // Event Monitor & Diagnostics modal (Etapa 8)
  const [monitorPixelId, setMonitorPixelId] = useState<string | null>(null);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorData, setMonitorData] = useState<EventMonitorPayload | null>(null);

  const pixelScriptFor = (id: string) =>
    `<script src="${origin || "https://rrbfyutm.vercel.app"}/api/pixel.js?id=${id}" async></script>`;

  async function openMonitor(pixelConfigId: string) {
    if (!dashboardId) return;
    setMonitorPixelId(pixelConfigId);
    setMonitorLoading(true);
    setMonitorData(null);
    try {
      const res = await fetch(
        `/api/integrations/pixel-events?dashboardId=${encodeURIComponent(dashboardId)}&pixelConfigId=${encodeURIComponent(pixelConfigId)}`,
        { cache: "no-store" },
      );
      const data = (await res.json()) as EventMonitorPayload;
      setMonitorData(data);
    } catch {
      setMonitorData({ ok: false, error: "Falha de comunicação ao carregar o monitor." });
    } finally {
      setMonitorLoading(false);
    }
  }

  function openAddDrawer() {
    setError(null);
    setEditingPixelId(null);
    setName("");
    setMetaPixels([]);
    setPixelInput("");
    setTokenInput("");
    setNicknameInput("");
    setAllowedDomainsInput("");
    setPixelStatus("active");
    setClearLegacyTestCode(false);
    setLeadEnabled(false);
    setLeadRuleType("form_submit");
    setLeadRuleValue("");
    setAtcEnabled(false);
    setAtcRuleType("css_selector");
    setAtcRuleValue("");
    setIcEnabled(true);
    setIcRuleType("contains_text");
    setIcButtonTexts(["QUERO APROVEITAR"]);
    setIcButtonDraft("");
    setPurchaseSendMode("approved_only");
    setPurchaseValueMode("sale_value");
    setProductName("");
    setDeliveryMethod("both");
    setDrawerOpen(true);
  }

  function openEditDrawer(p: PixelConfigItem) {
    setError(null);
    setEditingPixelId(p.id);
    setName(p.name);
    const ids = p.pixel_id
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    setMetaPixels(
      ids.map((pixelId, idx) => ({
        pixelId,
        token: "",
        nickname: idx === 0 ? p.nickname ?? "" : "",
      })),
    );
    setPixelInput("");
    setTokenInput("");
    setNicknameInput(p.nickname ?? "");
    setAllowedDomainsInput((p.allowed_domains ?? []).join("\n"));
    setPixelStatus(p.status === "inactive" ? "inactive" : "active");
    setClearLegacyTestCode(false);
    setLeadEnabled(Boolean(p.lead_enabled));
    setLeadRuleType(p.lead_rule_type || "form_submit");
    setLeadRuleValue(p.lead_rule_value ?? "");
    setAtcEnabled(Boolean(p.atc_enabled));
    setAtcRuleType(p.atc_rule_type || "css_selector");
    setAtcRuleValue(p.atc_rule_value ?? "");
    setIcEnabled(p.ic_enabled !== false);
    setIcRuleType(p.ic_rule_type || "contains_text");
    const parsedButtons = (p.ic_button_text || "QUERO APROVEITAR")
      .split(/[|\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    setIcButtonTexts(parsedButtons.length > 0 ? parsedButtons : ["QUERO APROVEITAR"]);
    setIcButtonDraft("");
    setPurchaseSendMode(p.purchase_send_mode || "approved_only");
    setPurchaseValueMode(p.purchase_value_mode || "sale_value");
    setProductName(p.product_name ?? "");
    setDeliveryMethod(p.delivery_method || "both");
    setDrawerOpen(true);
  }

  function confirmMetaPixelChip() {
    if (!pixelInput.trim()) return;
    setMetaPixels((prev) => [
      ...prev,
      {
        pixelId: pixelInput.trim(),
        token: tokenInput.trim(),
        nickname: nicknameInput.trim(),
      },
    ]);
    setPixelInput("");
    setTokenInput("");
    setNicknameInput("");
  }

  function addButtonTextChip() {
    const val = icButtonDraft.trim();
    if (!val) return;
    if (!icButtonTexts.some((t) => t.toLowerCase() === val.toLowerCase())) {
      setIcButtonTexts((prev) => [...prev, val]);
    }
    setIcButtonDraft("");
  }

  async function onSavePixel() {
    setError(null);
    const rawList = [
      ...metaPixels,
      ...(pixelInput.trim()
        ? [
            {
              pixelId: pixelInput.trim(),
              token: tokenInput.trim(),
              nickname: nicknameInput.trim(),
            },
          ]
        : []),
    ];
    const list = rawList.filter(
      (item, idx, arr) =>
        arr.findIndex((x) => x.pixelId === item.pixelId) === idx,
    );

    if (!name.trim()) {
      setError("Informe o Nome do Pixel.");
      return;
    }
    if (list.length === 0) {
      setError("Informe ao menos um ID do Pixel Meta.");
      return;
    }

    const finalButtonTexts = icButtonDraft.trim()
      ? Array.from(new Set([...icButtonTexts, icButtonDraft.trim()]))
      : icButtonTexts;

    const isEditing = Boolean(editingPixelId);
    setSaving(true);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: isEditing ? "update_pixel" : "create_pixel",
        ...(isEditing ? { id: editingPixelId } : {}),
        name: name.trim(),
        pixel_id: list.map((p) => p.pixelId).join(","),
        access_token:
          tokenInput.trim() || (list.length === 1 ? list[0]?.token || "" : ""),
        pixel_credentials: list
          .filter((p) => p.token.trim())
          .map((p) => ({
            pixel_id: p.pixelId,
            access_token: p.token.trim(),
          })),
        ad_account_id: adAccountId || null,
        nickname: list[0]?.nickname || nicknameInput.trim() || "",
        product_name: productName.trim() || null,
        allowed_domains: allowedDomainsInput,
        status: pixelStatus,
        clear_test_event_code: clearLegacyTestCode,
        delivery_method: deliveryMethod,
        dashboard_id: dashboardId,
        lead_enabled: leadEnabled,
        lead_rule_type: leadRuleType,
        lead_rule_value: leadRuleValue.trim() || null,
        atc_enabled: atcEnabled,
        atc_rule_type: atcRuleType,
        atc_rule_value: atcRuleValue.trim() || null,
        ic_enabled: icEnabled,
        ic_rule_type: icRuleType,
        ic_button_text:
          finalButtonTexts.length > 0
            ? finalButtonTexts.join(" | ")
            : "QUERO APROVEITAR",
        purchase_send_mode: purchaseSendMode,
        purchase_value_mode: purchaseValueMode,
      }),
    });
    const json = (await res.json()) as {
      ok?: boolean;
      error?: string;
      pixel?: { id: string };
    };
    setSaving(false);

    if (!res.ok || !json.ok || !json.pixel) {
      setError(
        json.error ??
          (isEditing ? "Erro ao atualizar Pixel." : "Erro ao criar Pixel."),
      );
      return;
    }

    setDrawerOpen(false);
    setEditingPixelId(null);
    if (!isEditing) {
      setCreatedPixelId(json.pixel.id);
    }
    setName("");
    setMetaPixels([]);
    setPixelInput("");
    setTokenInput("");
    setNicknameInput("");
    await onReload();
  }

  async function onDelete(id: string) {
    await fetch(`/api/integrations?type=pixel&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await onReload();
  }

  const editingCurrent = editingPixelId
    ? pixels.find((p) => p.id === editingPixelId) ?? null
    : null;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Utilize Pixels para aumentar a inteligência das campanhas"
          description="Qualquer Pixel cadastrado utiliza automaticamente o motor universal (Navegador, Servidor CAPI ou Ambos com desduplicação por Event ID)."
          action={
            <Button size="sm" onClick={openAddDrawer}>
              <Plus /> Adicionar Pixel
            </Button>
          }
        />
        <div className="p-5">
          {pixels.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-app/60 p-8 text-center">
              <Code2 className="mx-auto mb-2 size-7 text-primary" />
              <p className="text-sm font-medium text-fg">
                Nenhum Pixel configurado ainda neste dashboard
              </p>
              <p className="mt-1 text-xs text-muted">
                Clique em <strong>Adicionar Pixel</strong> para configurar seu Pixel Meta, domínios autorizados e regras de eventos.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pixels.map((p) => {
                const opStatus: OperationalPixelStatus =
                  p.connection_status ??
                  (p.status !== "active" ? "inactive" : "registered");
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-line bg-elevated/30 p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-fg">{p.name}</p>
                          <Badge tone={operationalTone(opStatus)}>
                            {opStatus === "pending" ? "Leitura não confirmada" : opStatus === "invalid_token" ? "Falha na leitura do token" : CONNECTION_STATUS_LABELS[opStatus] ?? opStatus}
                          </Badge>
                          {p.status === "active" && p.delivery_method !== "browser" && <Badge tone={p.capi_delivery?.status==="accepted"?"positive":p.capi_delivery?.status==="rejected"?"negative":"warning"}>
                            {p.capi_delivery?.status==="accepted"?"CAPI conectado":p.capi_delivery?.status==="partial"?"CAPI parcialmente confirmado":p.capi_delivery?.status==="rejected"?"CAPI rejeitado":"CAPI não confirmado"}
                          </Badge>}
                          {p.is_dedicated_test && (
                            <Badge tone="primary">Ambiente de testes</Badge>
                          )}
                        </div>
                        {p.capi_delivery?.lastAcceptedAt && <p className="text-[11px] text-muted">Última aceitação CAPI dos destinos confirmados: {new Date(p.capi_delivery.lastAcceptedAt).toLocaleString("pt-BR")} · {p.capi_delivery.accepted}/{p.capi_delivery.total} destinos. A permissão de leitura é independente do envio.</p>}
                        <p className="metric text-xs text-muted">
                          ID Meta: {p.pixel_id} · Modo: {deliveryModeLabel(p.delivery_method)} ·
                          Produto: {p.product_name || "Qualquer (padrão)"} · CAPI:{" "}
                          {p.has_access_token ? p.access_token_masked : "Não informado"}
                        </p>
                        <p className="text-[11px] text-muted">
                          Domínios autorizados:{" "}
                          <span className="text-fg">
                            {p.allowed_domains?.length
                              ? p.allowed_domains.join(", ")
                              : "Não configurado (necessário para CAPI web)"}
                          </span>
                          {p.last_activity_at
                            ? ` · Última atividade: ${new Date(p.last_activity_at).toLocaleString("pt-BR")}`
                            : ""}
                          {p.test_event_code && !p.is_dedicated_test
                            ? ` · Código TEST legado (${p.test_event_code}) — ignorado em vendas reais`
                            : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openMonitor(p.id)}
                        >
                          <Activity /> Monitor
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditDrawer(p)}
                        >
                          <Pencil /> Editar
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setCreatedPixelId(p.id)}
                        >
                          <Code2 /> Ver código
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => onDelete(p.id)}
                        >
                          <Trash2 /> Excluir
                        </Button>
                      </div>
                    </div>
                    {onTestCapi && p.status==="active" && p.delivery_method!=="browser" && <Button type="button" variant="secondary" size="sm" onClick={()=>onTestCapi(p.id)}><CheckCircle2/>Testar conexão CAPI</Button>}
                    <PixelConnectionCheck
                      key={`${p.id}:${p.pixel_id}:${p.access_token_masked}:${p.status}`}
                      id={p.id}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* Drawer lateral: Adicionar / Editar Pixel */}
      {drawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-base font-semibold text-fg">
                {editingPixelId ? "Editar Pixel" : "Adicionar Pixel"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setEditingPixelId(null);
                }}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              <div>
                <label className="label">Nome</label>
                <input
                  className="input"
                  placeholder="Ex.: Meu Produto Principal"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Tipo de Pixel</label>
                  <select className="input" defaultValue="meta">
                    <option value="meta">Meta (Facebook)</option>
                  </select>
                </div>
                <div>
                  <label className="label">Status</label>
                  <select
                    className="input"
                    value={pixelStatus}
                    onChange={(e) =>
                      setPixelStatus(e.target.value === "inactive" ? "inactive" : "active")
                    }
                  >
                    <option value="active">Ativo</option>
                    <option value="inactive">Inativo</option>
                  </select>
                </div>
              </div>

              {/* Pixels da Meta */}
              <div className="space-y-3 rounded-xl border border-line bg-app/70 p-4">
                <p className="text-sm font-semibold text-fg">Pixels da Meta</p>

                {metaPixels.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {metaPixels.map((mp, idx) => (
                      <span
                        key={mp.pixelId + idx}
                        className="inline-flex items-center gap-1.5 rounded-md border border-line bg-elevated px-2.5 py-1 text-xs text-fg"
                      >
                        {mp.pixelId}
                        <button
                          type="button"
                          onClick={() =>
                            setMetaPixels((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-muted hover:text-negative"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div>
                  <label className="label">ID do Pixel Meta</label>
                  <input
                    name="meta_pixel_id"
                    autoComplete="off"
                    className="input metric"
                    placeholder="Ex.: 1624299035805660"
                    value={pixelInput}
                    onChange={(e) => setPixelInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Token (API de Conversões / CAPI)</label>
                  <input
                    name="meta_capi_token"
                    type="password"
                    autoComplete="new-password"
                    className="input"
                    placeholder={
                      editingCurrent?.has_access_token
                        ? `Atual (${editingCurrent.access_token_masked}) — deixe vazio para manter`
                        : "Cole o token da API de Conversões"
                    }
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">Apelido (opcional)</label>
                  <input
                    className="input"
                    placeholder="Apelido para identificar o Pixel"
                    value={nicknameInput}
                    onChange={(e) => setNicknameInput(e.target.value)}
                  />
                </div>
                <div>
                  <label className="label">
                    Conta de anúncios Meta vinculada (este dashboard)
                  </label>
                  <select
                    className="input"
                    value={adAccountId}
                    onChange={(e) => setAdAccountId(e.target.value)}
                  >
                    <option value="">Nenhuma conta vinculada</option>
                    {metaAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({acc.account_id})
                        {acc.business_name ? ` — ${acc.business_name}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label">
                    Domínios autorizados (um por linha ou separados por vírgula)
                  </label>
                  <textarea
                    className="input min-h-[64px] font-mono text-xs"
                    placeholder={"Ex.:\ncavandoopoco.vercel.app"}
                    value={allowedDomainsInput}
                    onChange={(e) => setAllowedDomainsInput(e.target.value)}
                  />
                  <p className="mt-1 text-[11px] text-muted">
                    Obrigatório para envio seguro de PageView e InitiateCheckout via CAPI.
                  </p>
                </div>
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={confirmMetaPixelChip}
                    disabled={!pixelInput.trim()}
                  >
                    <Plus /> Confirmar Pixel
                  </Button>
                </div>
              </div>

              <div className="rounded-lg border border-line bg-app/50 p-3 text-[11px] text-muted space-y-2">
                <p>
                  Para testar eventos CAPI com código <code className="text-fg">TEST</code>{" "}
                  sem alterar o pixel de produção, utilize{" "}
                  <strong className="text-fg">Integrações &gt; Testes &gt; 2. Testar conexão do Pixel Meta</strong>.
                </p>
                {editingCurrent?.pixel_credentials_meta && editingCurrent.pixel_credentials_meta.length > 0 && (
                  <p className="text-positive">
                    Credenciais individuais configuradas para:{" "}
                    {editingCurrent.pixel_credentials_meta
                      .map((c) => `${c.pixel_id} (${c.token_masked ?? "salvo"})`)
                      .join(", ")}
                  </p>
                )}
                {editingCurrent?.test_event_code && (
                  <label className="flex cursor-pointer items-center gap-2 text-chart-amber">
                    <input
                      type="checkbox"
                      checked={clearLegacyTestCode}
                      onChange={(e) => setClearLegacyTestCode(e.target.checked)}
                      className="size-3.5 accent-primary"
                    />
                    Limpar código TEST legado ({editingCurrent.test_event_code})
                  </label>
                )}
                {editingCurrent && dashboardId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
                    <span>
                      Ambiente:{" "}
                      <strong className="text-fg">
                        {editingCurrent.is_dedicated_test ? "Pixel dedicado de TESTE" : "Produção"}
                      </strong>
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={async () => {
                        const nextVal = !editingCurrent.is_dedicated_test;
                        const res = await fetch("/api/integrations", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({
                            action: "set_dedicated_test",
                            id: editingCurrent.id,
                            dashboard_id: dashboardId,
                            is_dedicated_test: nextVal,
                            confirm: true,
                          }),
                        });
                        if (res.ok) await onReload();
                      }}
                    >
                      {editingCurrent.is_dedicated_test
                        ? "Marcar como Produção"
                        : "Marcar como Teste Dedicado"}
                    </Button>
                  </div>
                )}
              </div>

              {/* Regra de Lead */}
              <div className="space-y-2 border-t border-line pt-4">
                <p className="text-sm font-semibold text-fg">Regra de Lead</p>
                <label className="label">Envio de Lead</label>
                <select
                  className="input"
                  value={leadEnabled ? "enabled" : "disabled"}
                  onChange={(e) => setLeadEnabled(e.target.value === "enabled")}
                >
                  <option value="disabled">Desabilitado</option>
                  <option value="enabled">Habilitado (apenas ações reais)</option>
                </select>
                {leadEnabled && (
                  <div className="space-y-2 pt-1">
                    <select
                      className="input"
                      value={leadRuleType}
                      onChange={(e) => setLeadRuleType(e.target.value)}
                    >
                      <option value="form_submit">Submissão de formulário real</option>
                      <option value="css_selector">Seletor CSS específico</option>
                      <option value="url_contains">URL de clique contém</option>
                      <option value="custom_event">Chamada explícita window.RRBFY.track</option>
                    </select>
                    {leadRuleType !== "custom_event" && (
                      <input
                        className="input font-mono text-xs"
                        value={leadRuleValue}
                        onChange={(e) => setLeadRuleValue(e.target.value)}
                        placeholder={
                          leadRuleType === "form_submit"
                            ? "Opcional: ID ou seletor do formulário (padrão: forms com email/tel)"
                            : leadRuleType === "css_selector"
                              ? "Ex.: .btn-lead, #form-contato"
                              : "Ex.: /obrigado-lead"
                        }
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Regra de Add To Cart */}
              <div className="space-y-2 border-t border-line pt-4">
                <p className="text-sm font-semibold text-fg">Regra de Add To Cart</p>
                <label className="label">Envio de Add To Cart</label>
                <select
                  className="input"
                  value={atcEnabled ? "enabled" : "disabled"}
                  onChange={(e) => setAtcEnabled(e.target.value === "enabled")}
                >
                  <option value="disabled">Desabilitado</option>
                  <option value="enabled">Habilitado (apenas ações reais)</option>
                </select>
                {atcEnabled && (
                  <div className="space-y-2 pt-1">
                    <select
                      className="input"
                      value={atcRuleType}
                      onChange={(e) => setAtcRuleType(e.target.value)}
                    >
                      <option value="css_selector">Seletor CSS específico</option>
                      <option value="contains_text">Botão contém texto</option>
                      <option value="url_contains">URL contém</option>
                      <option value="custom_event">Chamada explícita window.RRBFY.track</option>
                    </select>
                    {atcRuleType !== "custom_event" && (
                      <input
                        className="input font-mono text-xs"
                        value={atcRuleValue}
                        onChange={(e) => setAtcRuleValue(e.target.value)}
                        placeholder={
                          atcRuleType === "css_selector"
                            ? "Ex.: .add-to-cart, [data-add-cart]"
                            : atcRuleType === "contains_text"
                              ? "Ex.: ADICIONAR AO CARRINHO"
                              : "Ex.: /carrinho"
                        }
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Regra de Initiate Checkout */}
              <div className="space-y-3 border-t border-line pt-4">
                <p className="text-sm font-semibold text-fg">Regra de Initiate Checkout</p>
                <div>
                  <label className="label">Envio de Initiate Checkout</label>
                  <select
                    className="input"
                    value={icEnabled ? "enabled" : "disabled"}
                    onChange={(e) => setIcEnabled(e.target.value === "enabled")}
                  >
                    <option value="enabled">Habilitado</option>
                    <option value="disabled">Desabilitado</option>
                  </select>
                </div>
                {icEnabled && (
                  <>
                    <div>
                      <label className="label">Regra de Detecção</label>
                      <select
                        className="input"
                        value={icRuleType}
                        onChange={(e) => setIcRuleType(e.target.value)}
                      >
                        <option value="contains_text">Contém texto</option>
                        <option value="url_contains">URL contém</option>
                        <option value="css_selector">Seletor CSS</option>
                        <option value="s2s">S2S Postback</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Marcar se o botão de compra contém</label>
                      {icButtonTexts.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {icButtonTexts.map((txt) => (
                            <span
                              key={txt}
                              className="inline-flex items-center gap-1.5 rounded-md border border-primary/30 bg-primary/15 px-2.5 py-1 text-xs font-medium text-fg"
                            >
                              {txt}
                              <button
                                type="button"
                                aria-label={`Remover ${txt}`}
                                onClick={() =>
                                  setIcButtonTexts((prev) =>
                                    prev.filter((t) => t !== txt),
                                  )
                                }
                                className="text-muted hover:text-negative"
                              >
                                <X className="size-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          className="input"
                          value={icButtonDraft}
                          onChange={(e) => setIcButtonDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addButtonTextChip();
                            }
                          }}
                          placeholder="Ex.: COMPRAR AGORA (Enter para adicionar)"
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={addButtonTextChip}
                          disabled={!icButtonDraft.trim()}
                        >
                          <Plus /> Adicionar
                        </Button>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Regra de Purchase */}
              <div className="space-y-3 border-t border-line pt-4">
                <p className="text-sm font-semibold text-fg">Regra de Purchase</p>
                <div>
                  <label className="label">Configuração de envio</label>
                  <select
                    className="input"
                    value={purchaseSendMode}
                    onChange={(e) => setPurchaseSendMode(e.target.value)}
                  >
                    <option value="approved_only">Apenas vendas aprovadas</option>
                    <option value="all_sales">Todas as vendas</option>
                  </select>
                </div>
                <div>
                  <label className="label">Valor do Envio</label>
                  <select
                    className="input"
                    value={purchaseValueMode}
                    onChange={(e) => setPurchaseValueMode(e.target.value)}
                  >
                    <option value="sale_value">Valor da venda</option>
                    <option value="commission_only">Apenas comissão</option>
                  </select>
                </div>
                <div>
                  <label className="label">Produto (opcional)</label>
                  <input
                    className="input"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="Qualquer (use para isolar múltiplos pixels)"
                  />
                </div>
                <div>
                  <label className="label">Envio de eventos</label>
                  <select
                    className="input"
                    value={deliveryMethod}
                    onChange={(e) =>
                      setDeliveryMethod(e.target.value as "browser" | "server" | "both")
                    }
                  >
                    <option value="both">Navegador + Servidor (CAPI)</option>
                    <option value="server">Somente Servidor (CAPI)</option>
                    <option value="browser">Somente Navegador</option>
                  </select>
                </div>
              </div>

              {error && (
                <p className="rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-xs text-negative">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
              <Button
                variant="secondary"
                onClick={() => {
                  setDrawerOpen(false);
                  setEditingPixelId(null);
                }}
              >
                Fechar
              </Button>
              <Button onClick={onSavePixel} disabled={saving}>
                {saving && <Loader2 className="animate-spin" />}
                {editingPixelId ? "Salvar alterações" : "Salvar Pixel"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Monitor e Diagnóstico Individual do Pixel (Etapa 8) */}
      {monitorPixelId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex items-center gap-2 text-base font-semibold text-fg">
                <Activity className="size-5 text-primary" />
                Monitor de Eventos e Diagnóstico
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={monitorLoading}
                  onClick={() => openMonitor(monitorPixelId)}
                >
                  <RefreshCw className={monitorLoading ? "animate-spin" : ""} /> Atualizar
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setMonitorPixelId(null);
                    setMonitorData(null);
                  }}
                  className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              {monitorLoading && (
                <div className="flex h-32 items-center justify-center">
                  <Loader2 className="size-6 animate-spin text-primary" />
                </div>
              )}

              {!monitorLoading && monitorData && !monitorData.ok && (
                <p className="rounded-lg border border-negative/30 bg-negative/10 p-3 text-negative">
                  {monitorData.error || "Não foi possível carregar o monitor."}
                </p>
              )}

              {!monitorLoading && monitorData?.ok && monitorData.pixel && (
                <>
                  {monitorData.migrationPending && (
                    <div className="rounded-lg border border-chart-amber/30 bg-chart-amber/10 p-3 text-chart-amber">
                      Aplique a migration <code>013_universal_tracking_engine.sql</code> no Supabase para ativar o histórico persistente de eventos e os domínios autorizados.
                    </div>
                  )}

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <div className="rounded-lg border border-line bg-app p-3">
                      <p className="text-muted">Pixel / Dashboard</p>
                      <p className="mt-0.5 font-medium text-fg">
                        {monitorData.pixel.name} ({monitorData.pixel.pixel_id})
                      </p>
                      <p className="text-[11px] text-muted">{monitorData.pixel.dashboard_name}</p>
                    </div>
                    <div className="rounded-lg border border-line bg-app p-3">
                      <p className="text-muted">Estado / Modo</p>
                      <p className="mt-0.5">
                        <Badge tone={operationalTone(monitorData.pixel.connection_status)}>
                          {CONNECTION_STATUS_LABELS[monitorData.pixel.connection_status]}
                        </Badge>
                      </p>
                      <p className="mt-1 text-[11px] text-muted">
                        {deliveryModeLabel(monitorData.pixel.delivery_method)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-app p-3">
                      <p className="text-muted">Resumo de eventos</p>
                      <p className="mt-0.5 font-mono font-medium text-fg">
                        {monitorData.counts?.accepted ?? 0} aceito(s) ·{" "}
                        {monitorData.counts?.rejected ?? 0} rejeitado(s)
                      </p>
                      <p className="text-[11px] text-muted">
                        {monitorData.counts?.dedupPairs ?? 0} par(es) Nav+Srv ·{" "}
                        {monitorData.counts?.duplicates ?? 0} dup. bloqueada(s)
                      </p>
                    </div>
                  </div>

                  {monitorData.stages && (
                    <div className="grid gap-2 sm:grid-cols-5">
                      {[
                        { label: "Script carregado", ok: monitorData.stages.scriptLoaded },
                        { label: "Evento capturado", ok: monitorData.stages.eventCaptured },
                        { label: "Entregue RRBFY", ok: monitorData.stages.deliveredToRrbfy },
                        { label: "Aceito Meta CAPI", ok: monitorData.stages.acceptedByMeta },
                        { label: "Desdup. verificada", ok: monitorData.stages.deduplicationVerified },
                      ].map((st) => (
                        <div
                          key={st.label}
                          className="rounded-lg border border-line bg-app px-2.5 py-2 text-center"
                        >
                          <p className={st.ok ? "font-semibold text-positive" : "text-muted"}>
                            {st.ok ? "OK" : "Pendente"}
                          </p>
                          <p className="mt-0.5 text-[10px] text-muted">{st.label}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  {(monitorData.events?.length ?? 0) === 0 ? (
                    <div className="rounded-lg border border-dashed border-line bg-app/50 p-6 text-center text-muted">
                      Nenhum evento registrado ainda para este Pixel.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-line bg-app">
                      <table className="w-full text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-line text-muted">
                            <th className="px-3 py-2 font-medium">Evento / Data</th>
                            <th className="px-3 py-2 font-medium">Canal</th>
                            <th className="px-3 py-2 font-medium">Event ID</th>
                            <th className="px-3 py-2 font-medium">Status</th>
                            <th className="px-3 py-2 font-medium">HTTP / Aceitos</th>
                            <th className="px-3 py-2 font-medium">Desdup.</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {monitorData.events!.map((ev) => (
                            <tr key={ev.id}>
                              <td className="px-3 py-2">
                                <p className="font-medium text-fg">
                                  {ev.event_name}
                                  {ev.is_test ? " (TESTE)" : ""}
                                </p>
                                <p className="text-[10px] text-muted">
                                  {new Date(ev.created_at).toLocaleString("pt-BR")}
                                </p>
                              </td>
                              <td className="px-3 py-2 text-muted">
                                {ev.channel === "server" ? "Servidor" : "Navegador"}
                              </td>
                              <td className="px-3 py-2 font-mono text-muted">{ev.event_id}</td>
                              <td className="px-3 py-2">
                                <Badge
                                  tone={
                                    ev.delivery_status === "accepted"
                                      ? "positive"
                                      : ev.delivery_status === "rejected" || ev.delivery_status === "ambiguous_blocked"
                                        ? "negative"
                                        : "neutral"
                                  }
                                >
                                  {eventStatusLabel(ev.delivery_status)}
                                </Badge>
                              </td>
                              <td className="px-3 py-2 font-mono text-muted">
                                {ev.http_status ?? "—"} / {ev.events_received ?? 0}
                                {ev.meta_error_code ? ` (#${ev.meta_error_code})` : ""}
                              </td>
                              <td className="px-3 py-2">
                                {ev.deduplicationPaired ? (
                                  <Badge tone="positive">Par Nav+Srv</Badge>
                                ) : ev.possibleDuplicate ? (
                                  <Badge tone="warning">Duplicidade</Badge>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Pixel criado com sucesso + Código do Pixel */}
      {createdPixelId && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card w-full max-w-lg animate-pop-in overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div className="flex items-center gap-2 text-base font-semibold text-fg">
                <CheckCircle2 className="size-5 text-positive" />
                Código do Pixel Universal
              </div>
              <button
                type="button"
                onClick={() => setCreatedPixelId(null)}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <p className="text-muted">
                Instale o código abaixo no <code className="text-fg">&lt;head&gt;</code> da sua página de vendas:
              </p>
              <div>
                <p className="mb-1.5 font-medium text-fg">Código do Pixel</p>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-app p-3">
                  <code className="font-mono break-all text-positive-bright">
                    {pixelScriptFor(createdPixelId)}
                  </code>
                  <CopyBtn text={pixelScriptFor(createdPixelId)} />
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-line px-5 py-3.5">
              <Button onClick={() => setCreatedPixelId(null)}>Fechar</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

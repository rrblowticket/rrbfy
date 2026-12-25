"use client";

import { useState } from "react";
import type { PixelConnectionResult, PixelConnectionStatus } from "@/lib/meta/pixel-connection";
import type { CapiTestResult } from "@/lib/meta/capi-test";
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Loader2,
  Pencil,
  Plus,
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
  nickname?: string | null;
  lead_enabled?: boolean;
  atc_enabled?: boolean;
  ic_enabled?: boolean;
  ic_rule_type?: string;
  ic_button_text?: string;
  purchase_send_mode?: string;
  purchase_value_mode?: string;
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
      const data = await res.json() as {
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
        {loading ? "Verificando..." : "Testar conexão Meta"}
      </Button>
      <div aria-live="polite" className="space-y-2 text-xs">
        {error && <p className="text-negative">{error}</p>}
        {results && (
          <div className="space-y-2 rounded-lg border border-line bg-app/60 p-3">
            {results.map((r) => (
              <div key={r.pixelId} className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-fg">Pixel {r.pixelId}</span>
                <span className={r.status === "readable" ? "text-positive" : "text-muted"}>
                  {connectionLabels[r.status]}{r.httpStatus ? ` · HTTP ${r.httpStatus}` : ""}{r.metaCode !== undefined ? ` · código ${r.metaCode}` : ""}
                </span>
              </div>
            ))}
            {checkedAt && <p className="text-muted">Verificado em: {new Date(checkedAt).toLocaleString("pt-BR")}</p>}
            <p className="text-muted">Diagnóstico de leitura. Nenhum evento ou dado de cliente foi enviado. Este resultado não confirma recebimento de eventos, desduplicação ou autorização para otimizar anúncios.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function PixelCapiTest({ pixel, dashboardId }: { pixel: PixelConfigItem; dashboardId: string | null }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<CapiTestResult | null>(null);
  const [checkedAt, setCheckedAt] = useState("");
  const [eventName, setEventName] = useState("RRBFYDiagnostic");
  const dedicated = pixel.id === "8acd0199-f4eb-46a2-91f9-1457c9de19bb" && pixel.pixel_id.trim() === "1074323015695100";
  const ready = Boolean(dashboardId && pixel.status === "active" && pixel.has_access_token && /^TEST[A-Z0-9]{1,64}$/i.test(pixel.test_event_code ?? "") && /^\d{5,32}$/.test(pixel.pixel_id.trim()) && pixel.delivery_method !== "browser");

  async function run(kind: "diagnostic" | "simulated_purchase" = "diagnostic") {
    if (!ready || loading || (kind === "simulated_purchase" && !dedicated)) return;
    if (!window.confirm(kind === "simulated_purchase" ? "Enviar um Purchase simulado de R$ 0,00 exclusivamente ao pixel de testes? Não há pagamento, pedido real nem reenvio da venda." : "Enviar um único evento de diagnóstico usando o código TEST salvo? Use somente um conjunto de dados dedicado a testes. Nenhuma compra será criada.")) return;
    setLoading(true);
    setError("");
    setResult(null);
    setCheckedAt("");
    try {
      const res = await fetch("/api/integrations/pixel-capi-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: pixel.id, dashboardId, confirm: true, kind }),
        signal: AbortSignal.timeout(25000),
      });
      const data = await res.json() as { ok?: boolean; result?: CapiTestResult; checkedAt?: string; eventName?: string; error?: string };
      if (!res.ok || !data.ok || !data.result) {
        setError(data.error || "Não foi possível iniciar o teste.");
        return;
      }
      setResult(data.result);
      setEventName(data.eventName ?? "RRBFYDiagnostic");
      setCheckedAt(data.checkedAt ?? "");
    } catch {
      setError("Resposta não confirmada. Confira os Eventos de teste da Meta antes de tentar novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <Button type="button" variant="secondary" size="sm" disabled={loading || !ready} onClick={() => run("diagnostic")}>
        {loading ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
        {loading ? "Enviando teste..." : "Enviar evento de teste CAPI"}
      </Button>
      {dedicated && <Button type="button" variant="secondary" size="sm" disabled={loading || !ready} onClick={() => run("simulated_purchase")}>Testar Purchase simulado (R$ 0,00)</Button>}
      <p className="text-xs text-muted">
        {ready ? "Envia RRBFYDiagnostic pelo servidor, somente com o código de teste e sem dados de compradores." : "Requer um Pixel ativo com um único ID, token CAPI, código TEST e envio pelo servidor."}
      </p>
      <div aria-live="polite" className="space-y-2 text-xs">
        {error && <p className="text-negative">{error}</p>}
        {result && (
          <div className="space-y-1.5 rounded-lg border border-line bg-app/60 p-3">
            <p className={result.status === "accepted" ? "text-positive" : result.status === "rejected" ? "text-negative" : "text-muted"}>
              {result.status === "accepted" ? "Aceito pela API da Meta" : result.status === "rejected" ? "Rejeitado pela API da Meta" : result.status === "invalid_configuration" ? "Configuração inválida" : "Recebimento não confirmado"}
            </p>
            {result.httpStatus !== undefined && <p>HTTP: {result.httpStatus}</p>}
            {result.eventsReceived !== undefined && <p>Eventos recebidos: {result.eventsReceived}</p>}
            {result.metaCode !== undefined && <p>Código Meta: {result.metaCode}{result.metaSubcode !== undefined ? ` · Subcódigo: ${result.metaSubcode}` : ""}</p>}
            {result.traceId && <p className="break-all">Rastreio Meta: {result.traceId}</p>}
            {result.eventId && <p className="break-all">ID do evento: {result.eventId}</p>}
            {checkedAt && <p className="text-muted">Verificado em: {new Date(checkedAt).toLocaleString("pt-BR")}</p>}
            <p className="text-muted">Procure {eventName} com origem Servidor na aba Eventos de teste da Meta. {eventName === "Purchase" ? "Simulação sem venda real; confira o ID do evento. Não valida atribuição nem a entrega de uma compra real." : "Este envio não testa compras, atribuição ou desduplicação."}</p>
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
}: {
  pixels: PixelConfigItem[];
  dashboardId: string | null;
  origin: string;
  onReload: () => Promise<void>;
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

  const [leadEnabled, setLeadEnabled] = useState(false);
  const [atcEnabled, setAtcEnabled] = useState(false);
  const [icEnabled, setIcEnabled] = useState(true);
  const [icRuleType, setIcRuleType] = useState("contains_text");
  const [icButtonTexts, setIcButtonTexts] = useState<string[]>(["QUERO APROVEITAR"]);
  const [icButtonDraft, setIcButtonDraft] = useState("");
  const [purchaseSendMode, setPurchaseSendMode] = useState("approved_only");
  const [purchaseValueMode, setPurchaseValueMode] = useState("sale_value");
  const [productName, setProductName] = useState("");
  const [testEventCode, setTestEventCode] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState<"browser" | "server" | "both">("both");

  // Generated Pixel Script modal
  const [createdPixelId, setCreatedPixelId] = useState<string | null>(null);

  const pixelScriptFor = (id: string) =>
    `<script src="${origin || "https://rrbfyutm.vercel.app"}/api/pixel.js?id=${id}" async></script>`;

  function openAddDrawer() {
    setError(null);
    setEditingPixelId(null);
    setName("");
    setMetaPixels([]);
    setPixelInput("");
    setTokenInput("");
    setNicknameInput("");
    setLeadEnabled(false);
    setAtcEnabled(false);
    setIcEnabled(true);
    setIcRuleType("contains_text");
    setIcButtonTexts(["QUERO APROVEITAR"]);
    setIcButtonDraft("");
    setPurchaseSendMode("approved_only");
    setPurchaseValueMode("sale_value");
    setProductName("");
    setTestEventCode("");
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
    setLeadEnabled(Boolean(p.lead_enabled));
    setAtcEnabled(Boolean(p.atc_enabled));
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
    setTestEventCode(p.test_event_code ?? "");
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
          tokenInput.trim() || list.find((p) => p.token)?.token || "",
        nickname: list[0]?.nickname || nicknameInput.trim() || "",
        product_name: productName.trim() || null,
        test_event_code: testEventCode.trim() || null,
        delivery_method: deliveryMethod,
        dashboard_id: dashboardId,
        lead_enabled: leadEnabled,
        atc_enabled: atcEnabled,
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
    await fetch(`/api/integrations?type=pixel&id=${encodeURIComponent(id)}&dashboardId=${encodeURIComponent(dashboardId ?? "")}`, {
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
          description="Cada dashboard possui um único script de Pixel próprio. Você pode editar as regras sem trocar o código instalado na página."
          action={
            pixels.length === 0 ? (
              <Button size="sm" onClick={openAddDrawer}>
                <Plus /> Adicionar Pixel
              </Button>
            ) : null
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
                Clique em <strong>Adicionar Pixel</strong> para configurar seu Pixel Meta, regras de eventos e gerar o script exclusivo deste dashboard.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {pixels.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl border border-line bg-elevated/30 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-fg">{p.name}</p>
                      <p className="metric text-xs text-muted">
                        ID Meta: {p.pixel_id} · Tipo: Meta · Produto:{" "}
                        {p.product_name || "Qualquer"} · CAPI:{" "}
                        {p.has_access_token ? p.access_token_masked : "Não informado"}
                        {p.test_event_code ? ` · Teste: ${p.test_event_code}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="positive">Status: Ativado</Badge>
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
                  <PixelConnectionCheck key={`${p.id}:${p.pixel_id}:${p.access_token_masked}:${p.status}`} id={p.id} />
                  <PixelCapiTest key={`${p.id}:${p.pixel_id}:${p.test_event_code}:${p.access_token_masked}:${p.status}`} pixel={p} dashboardId={dashboardId} />
                </div>
              ))}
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
                  placeholder="Ex.: ALICATE AMPERIMETRO"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div>
                <label className="label">Tipo de Pixel</label>
                <select className="input" defaultValue="meta">
                  <option value="meta">Meta (Facebook)</option>
                </select>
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
                    Código de Evento de Teste CAPI (opcional — aba Eventos de Teste da Meta)
                  </label>
                  <input
                    className="input font-mono text-xs"
                    placeholder="Ex.: TEST98552 (remova após testar)"
                    value={testEventCode}
                    onChange={(e) => setTestEventCode(e.target.value)}
                  />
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
                  <option value="enabled">Habilitado</option>
                </select>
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
                  <option value="enabled">Habilitado</option>
                </select>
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
                    placeholder="Qualquer (deixe vazio para todos)"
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
                Pixel criado com sucesso!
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
                Agora basta colocar o código abaixo no <code className="text-fg">&lt;head&gt;</code> da sua página de vendas:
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

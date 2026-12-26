"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { PixelConfigItem } from "./pixel-panel";

type CapiDiagnosticResult = {
  kind: "diagnostic" | "simulated_purchase";
  pixelId: string;
  pixelName: string;
  eventName: string;
  origin: "server";
  checkedAt: string;
  savedToPixelConfig: boolean;
  result: {
    status: "accepted" | "rejected" | "unavailable" | "invalid_configuration";
    eventId?: string;
    httpStatus?: number;
    eventsReceived?: number;
    metaCode?: number;
    metaSubcode?: number;
    traceId?: string;
  };
};

type PageSessionResult = {
  kind: "page_session";
  sessionId: string;
  pixelId: string;
  pixelName: string;
  targetOrigin: string;
  testPageUrl: string;
  expiresAt: string;
  savedToPixelConfig: boolean;
};

type SessionEventRow = {
  id: string;
  event_name: string;
  event_id: string;
  channel: "browser" | "server";
  delivery_status: string;
  http_status: number | null;
  events_received: number | null;
  meta_error_code: number | null;
  deduplicationPaired: boolean;
  created_at: string;
};

function fmtDateTime(iso: string) {
  try {
    return new Date(iso).toLocaleString("pt-BR");
  } catch {
    return iso;
  }
}

function statusBadgeTone(status: string): "positive" | "negative" | "warning" | "neutral" {
  if (status === "accepted") return "positive";
  if (status === "rejected") return "negative";
  if (status === "unavailable" || status === "invalid_configuration" || status === "rate_limited") {
    return "warning";
  }
  return "neutral";
}

function statusLabel(status: string): string {
  if (status === "accepted") return "Aceito pela Meta";
  if (status === "rejected") return "Rejeitado pela Meta";
  if (status === "sent") return "Enviado (aguardando confirmação)";
  if (status === "inconclusive") return "Resultado inconclusivo";
  if (status === "expired_window") return "Fora da janela de 7 dias";
  if (status === "unavailable") return "Indisponível / não confirmado";
  if (status === "invalid_configuration") return "Configuração inválida";
  if (status === "captured") return "Executado no navegador";
  if (status === "received") return "Recebido no RRBFY";
  if (status === "duplicate") return "Duplicidade bloqueada";
  if (status === "rate_limited") return "Limite atingido";
  return status;
}

function parsePixelIdList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => /^\d{5,32}$/.test(s)),
    ),
  );
}

export function CapiEventsTestPanel({
  dashboardId,
  pixels,
}: {
  dashboardId: string | null;
  pixels: PixelConfigItem[];
}) {
  // Show exclusively pixels belonging to the active dashboard
  const dashboardPixels = pixels.filter(
    (p) => !dashboardId || p.dashboard_id === dashboardId,
  );

  const [selectedId, setSelectedId] = useState<string>(dashboardPixels[0]?.id ?? "");
  const [selectedMetaPixelId, setSelectedMetaPixelId] = useState<string>("");
  const [testCode, setTestCode] = useState("");
  const [testKind, setTestKind] = useState<"diagnostic" | "page_session" | "simulated_purchase">("diagnostic");
  const [pageUrl, setPageUrl] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diagResult, setDiagResult] = useState<CapiDiagnosticResult | null>(null);
  const [sessionResult, setSessionResult] = useState<PageSessionResult | null>(null);
  const [sessionEvents, setSessionEvents] = useState<SessionEventRow[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);

  const activePixelId =
    selectedId && dashboardPixels.some((p) => p.id === selectedId)
      ? selectedId
      : dashboardPixels[0]?.id ?? "";
  const selectedPixel = dashboardPixels.find((p) => p.id === activePixelId) ?? null;
  const metaPixelOptions = selectedPixel ? parsePixelIdList(selectedPixel.pixel_id) : [];
  const activeMetaPixelId =
    selectedMetaPixelId && metaPixelOptions.includes(selectedMetaPixelId)
      ? selectedMetaPixelId
      : metaPixelOptions[0] ?? "";

  async function runTest() {
    if (!dashboardId || !selectedPixel) {
      setError("Selecione um Pixel pertencente ao dashboard ativo.");
      return;
    }
    if (testKind === "simulated_purchase" && !selectedPixel.is_dedicated_test) {
      setError("Purchase simulado é permitido somente em um Pixel dedicado de teste.");
      return;
    }
    const cleanCode = testCode.trim();
    if (!/^TEST[A-Z0-9]{1,64}$/i.test(cleanCode)) {
      setError("Informe um código de evento de teste válido fornecido pela Meta (ex.: TEST3223).");
      return;
    }
    if (testKind === "page_session" && !pageUrl.trim()) {
      const fallbackDomain = selectedPixel.allowed_domains?.[0];
      if (!fallbackDomain) {
        setError("Informe a URL HTTPS da página que deseja testar.");
        return;
      }
    }

    setSubmitting(true);
    setError(null);
    if (testKind !== "page_session") {
      setDiagResult(null);
    } else {
      setSessionResult(null);
      setSessionEvents([]);
    }

    const effectivePageUrl =
      pageUrl.trim() ||
      (selectedPixel.allowed_domains?.[0]
        ? `https://${selectedPixel.allowed_domains[0]}/`
        : "");

    try {
      const res = await fetch("/api/integrations/pixel-capi-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedPixel.id,
          targetPixelId: activeMetaPixelId || undefined,
          dashboardId,
          kind: testKind,
          testEventCode: cleanCode,
          pageUrl: testKind === "page_session" ? effectivePageUrl : undefined,
          confirm: true,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || !json.ok) {
        setError(String(json.error ?? "Não foi possível executar o teste."));
        return;
      }

      if (testKind !== "page_session") {
        setDiagResult(json as unknown as CapiDiagnosticResult);
      } else {
        setSessionResult(json as unknown as PageSessionResult);
      }
    } catch {
      setError("Falha de rede ao comunicar com o servidor.");
    } finally {
      setSubmitting(false);
    }
  }

  async function endActiveSession() {
    if (!sessionResult || !dashboardId) return;
    setEndingSession(true);
    setError(null);
    try {
      await fetch(
        `/api/integrations/pixel-capi-test?sessionId=${encodeURIComponent(sessionResult.sessionId)}&dashboardId=${encodeURIComponent(dashboardId)}`,
        { method: "DELETE" },
      );
      setSessionResult(null);
      setSessionEvents([]);
    } catch {
      setError("Não foi possível encerrar a sessão agora.");
    } finally {
      setEndingSession(false);
    }
  }

  async function refreshSessionEvents() {
    if (!dashboardId || !selectedPixel || !sessionResult) return;
    setLoadingEvents(true);
    try {
      const res = await fetch(
        `/api/integrations/pixel-events?dashboardId=${encodeURIComponent(dashboardId)}&pixelConfigId=${encodeURIComponent(selectedPixel.id)}&onlyTest=1&sessionId=${encodeURIComponent(sessionResult.sessionId)}`,
        { cache: "no-store" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        events?: SessionEventRow[];
      };
      if (json.ok && Array.isArray(json.events)) {
        setSessionEvents(json.events);
      }
    } finally {
      setLoadingEvents(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Testar eventos Meta — CAPI"
        description="Teste isolado da API de Conversões (CAPI) usando o token salvo no RRBFY. O código TEST informado é usado apenas neste teste e nunca é salvo na configuração permanente de produção."
      />
      <div className="space-y-4 p-5 text-xs">
        <div className="flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/10 p-3.5 text-fg">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="leading-relaxed text-muted">
            <strong className="text-fg">Isolamento de produção garantido:</strong>{" "}
            executar testes aqui não salva o código <code className="text-fg">TEST</code> no
            pixel, não bloqueia nem redireciona compras reais e não envia Purchase simulado
            para pixels de produção.
          </p>
        </div>

        {dashboardPixels.length === 0 ? (
          <div className="rounded-xl border border-line bg-app p-4 text-center text-muted">
            Nenhum Pixel Meta cadastrado neste dashboard. Cadastre um Pixel na aba{" "}
            <strong className="text-fg">Pixel</strong> para testar eventos CAPI.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="capi-test-pixel" className="label">
                1. Pixel deste dashboard
              </label>
              <select
                id="capi-test-pixel"
                className="input"
                value={activePixelId}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setSelectedMetaPixelId("");
                  setTestKind("diagnostic");
                  setDiagResult(null);
                  setSessionResult(null);
                  setSessionEvents([]);
                  setError(null);
                }}
              >
                {dashboardPixels.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.pixel_id}) —{" "}
                    {p.status !== "active"
                      ? "Inativo"
                      : p.delivery_method === "browser"
                        ? "Somente navegador"
                        : p.delivery_method === "server"
                          ? "Somente servidor"
                          : "Navegador + Servidor"}
                  </option>
                ))}
              </select>
            </div>

            {metaPixelOptions.length > 1 && (
              <div>
                <label htmlFor="capi-test-target-pixel" className="label">
                  1b. Pixel Meta específico (múltiplos destinos)
                </label>
                <select
                  id="capi-test-target-pixel"
                  className="input font-mono"
                  value={activeMetaPixelId}
                  onChange={(e) => {
                    setSelectedMetaPixelId(e.target.value);
                    setDiagResult(null);
                    setSessionResult(null);
                    setSessionEvents([]);
                    setError(null);
                  }}
                >
                  {metaPixelOptions.map((pid) => (
                    <option key={pid} value={pid}>
                      {pid}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="capi-test-code" className="label">
                2. Código de evento de teste da Meta (efêmero)
              </label>
              <input
                id="capi-test-code"
                className="input font-mono"
                value={testCode}
                onChange={(e) => setTestCode(e.target.value.toUpperCase())}
                placeholder="Ex.: TEST3223"
                autoComplete="off"
              />
            </div>

            <div>
              <label htmlFor="capi-test-kind" className="label">
                3. Tipo de teste
              </label>
              <select
                id="capi-test-kind"
                className="input"
                value={testKind}
                onChange={(e) => {
                  setTestKind(e.target.value as "diagnostic" | "page_session" | "simulated_purchase");
                  setDiagResult(null);
                  setSessionResult(null);
                  setError(null);
                }}
              >
                <option value="diagnostic">
                  Teste de conexão CAPI (evento RRBFYDiagnostic)
                </option>
                <option value="page_session">
                  Teste de rastreamento da página (PageView + InitiateCheckout reais)
                </option>
                {selectedPixel?.is_dedicated_test && (
                  <option value="simulated_purchase">Purchase simulado (R$ 0,00 — somente teste dedicado)</option>
                )}
              </select>
            </div>

            {testKind === "page_session" && (
              <div>
                <label htmlFor="capi-test-page-url" className="label">
                  URL HTTPS da página de vendas
                </label>
                <input
                  id="capi-test-page-url"
                  className="input"
                  value={pageUrl}
                  onChange={(e) => setPageUrl(e.target.value)}
                  placeholder={
                    selectedPixel?.allowed_domains?.[0]
                      ? `https://${selectedPixel.allowed_domains[0]}/`
                      : "https://suapagina.vercel.app/"
                  }
                />
              </div>
            )}
          </div>
        )}

        {selectedPixel && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-app px-3 py-2 text-[11px] text-muted">
            <span>
              Token CAPI:{" "}
              <strong className={selectedPixel.has_access_token ? "text-positive" : "text-chart-amber"}>
                {selectedPixel.has_access_token ? "Configurado no servidor" : "Ausente"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Domínios autorizados:{" "}
              <strong className="text-fg">
                {selectedPixel.allowed_domains?.length
                  ? selectedPixel.allowed_domains.join(", ")
                  : "Não configurado"}
              </strong>
            </span>
            {selectedPixel.delivery_method === "browser" && (
              <>
                <span>·</span>
                <span className="text-chart-amber">
                  Este Pixel está em modo somente navegador; ative CAPI para enviar eventos pelo servidor.
                </span>
              </>
            )}
          </div>
        )}

        {testKind === "diagnostic" ? (
          <p className="text-[11px] text-muted">
            <strong className="text-fg">Escopo deste teste:</strong> envia apenas o evento
            técnico <code className="text-fg">RRBFYDiagnostic</code> para validar credencial e
            comunicação com a Meta CAPI. Não comprova sozinho que o script ou os botões da
            página de vendas estejam funcionando.
          </p>
        ) : testKind === "simulated_purchase" ? (
          <p className="text-[11px] text-muted">
            <strong className="text-fg">Escopo deste teste:</strong> envia Purchase de R$ 0,00, com código TEST, somente ao Pixel dedicado. Não cria pedido nem comprova o webhook.
          </p>
        ) : (
          <p className="text-[11px] text-muted">
            <strong className="text-fg">Escopo deste teste:</strong> gera um link temporário
            (15 min) para abrir a página real e testar <code className="text-fg">PageView</code> e{" "}
            <code className="text-fg">InitiateCheckout</code> com o código{" "}
            <code className="text-fg">TEST</code>, verificando navegador, servidor e
            desduplicação por <code className="text-fg">Event ID</code> sem afetar visitantes reais.
          </p>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-negative">
            <XCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={runTest}
            disabled={
              submitting ||
              !selectedPixel ||
              selectedPixel.status !== "active" ||
              selectedPixel.delivery_method === "browser" ||
              (testKind === "simulated_purchase" && !selectedPixel.is_dedicated_test)
            }
          >
            {submitting ? (
              <Loader2 className="animate-spin" />
            ) : testKind === "diagnostic" ? (
              <Send />
            ) : (
              <FlaskConical />
            )}
            {submitting
              ? "Processando..."
              : testKind === "diagnostic"
                ? "Enviar evento de teste CAPI"
                : testKind === "simulated_purchase"
                  ? "Enviar Purchase simulado"
                  : "Iniciar sessão de teste da página"}
          </Button>
        </div>

        {/* Detailed result for Flow 1: CAPI connection diagnostic */}
        {diagResult && (
          <div className="space-y-3 rounded-xl border border-line bg-app p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {diagResult.result.status === "accepted" ? (
                  <CheckCircle2 className="size-4 text-positive" />
                ) : (
                  <AlertTriangle className="size-4 text-chart-amber" />
                )}
                <strong className="text-sm text-fg">
                  {diagResult.kind === "simulated_purchase" ? "Resultado do Purchase simulado" : "Resultado do Teste de Conexão CAPI"}
                </strong>
              </div>
              <Badge tone={statusBadgeTone(diagResult.result.status)}>
                {statusLabel(diagResult.result.status)}
              </Badge>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[11px]">
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Pixel selecionado</p>
                <p className="mt-0.5 font-medium text-fg">
                  {diagResult.pixelName} ({diagResult.pixelId})
                </p>
              </div>
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Evento / Origem</p>
                <p className="mt-0.5 font-medium text-fg">
                  {diagResult.eventName} · Servidor (CAPI)
                </p>
              </div>
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Data e horário</p>
                <p className="mt-0.5 font-medium text-fg">
                  {fmtDateTime(diagResult.checkedAt)}
                </p>
              </div>
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Event ID</p>
                <p className="mt-0.5 break-all font-mono text-fg">
                  {diagResult.result.eventId ?? "—"}
                </p>
              </div>
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Status HTTP / Aceitos</p>
                <p className="mt-0.5 font-mono font-medium text-fg">
                  HTTP {diagResult.result.httpStatus ?? "—"} ·{" "}
                  {diagResult.result.eventsReceived ?? 0} aceito(s)
                </p>
              </div>
              <div className="rounded-lg border border-line bg-card px-3 py-2">
                <p className="text-muted">Código de erro (sanitizado)</p>
                <p className="mt-0.5 font-mono text-fg">
                  {diagResult.result.metaCode
                    ? `Meta #${diagResult.result.metaCode}${diagResult.result.metaSubcode ? ` (${diagResult.result.metaSubcode})` : ""}`
                    : "Nenhum"}
                </p>
              </div>
            </div>

            {diagResult.result.status !== "accepted" && (
              <p className="text-[11px] text-chart-amber">
                A Meta não confirmou o recebimento deste evento. Verifique o Token CAPI, as
                permissões do dataset e se o código TEST está ativo na aba “Testar eventos”
                do Gerenciador de Eventos.
              </p>
            )}
          </div>
        )}

        {/* Detailed result for Flow 2: Temporary page tracking session */}
        {sessionResult && (
          <div className="space-y-3 rounded-xl border border-line bg-app p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm text-fg">
                Sessão temporária de rastreamento pronta (15 min)
              </strong>
              <Badge tone="primary">Código TEST efêmero ativo</Badge>
            </div>
            <p className="text-[11px] text-muted">
              1. Abra o link abaixo para carregar a página em modo de teste.{" "}
              2. Confira o <code className="text-fg">PageView</code> e clique no botão de
              checkout para testar <code className="text-fg">InitiateCheckout</code>.{" "}
              3. Clique em <strong className="text-fg">Atualizar eventos capturados</strong>.{" "}
              Válido até {fmtDateTime(sessionResult.expiresAt)}.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={sessionResult.testPageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-primary-hover"
              >
                <ExternalLink className="size-3.5" /> Abrir página de teste
              </a>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={refreshSessionEvents}
                disabled={loadingEvents}
              >
                {loadingEvents ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <RefreshCw />
                )}
                Atualizar eventos capturados
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={endActiveSession}
                disabled={endingSession}
              >
                {endingSession ? <Loader2 className="animate-spin" /> : <XCircle />}
                Encerrar sessão
              </Button>
            </div>

            {sessionEvents.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-line bg-card">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="border-b border-line text-muted">
                      <th className="px-3 py-2 font-medium">Evento</th>
                      <th className="px-3 py-2 font-medium">Canal</th>
                      <th className="px-3 py-2 font-medium">Event ID</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">HTTP / Aceitos</th>
                      <th className="px-3 py-2 font-medium">Desdup.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {sessionEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-3 py-2 font-medium text-fg">{ev.event_name}</td>
                        <td className="px-3 py-2 text-muted">
                          {ev.channel === "server" ? "Servidor" : "Navegador"}
                        </td>
                        <td className="px-3 py-2 font-mono text-muted">{ev.event_id}</td>
                        <td className="px-3 py-2">
                          <Badge tone={statusBadgeTone(ev.delivery_status)}>
                            {statusLabel(ev.delivery_status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 font-mono text-muted">
                          {ev.http_status ?? "—"} / {ev.events_received ?? 0}
                          {ev.meta_error_code ? ` (#${ev.meta_error_code})` : ""}
                        </td>
                        <td className="px-3 py-2">
                          {ev.deduplicationPaired ? (
                            <Badge tone="positive">Par Nav+Srv</Badge>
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
          </div>
        )}
      </div>
    </Card>
  );
}

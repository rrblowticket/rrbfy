"use client";

import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Loader2,
  RefreshCw,
  X,
} from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { CapiDiagnostic, CapiDiagnosticStatus } from "@/lib/meta/capi-diagnostic";

type TrackingTest = {
  id: string;
  traffic_source: string;
  platform: string;
  test_url: string;
  status: "pending" | "passed" | "failed";
  details: Record<string, unknown>;
  created_at: string;
};

type CapiHistoryItem = CapiDiagnostic & { id: string; createdAt: string };

const capiLabels: Record<CapiDiagnosticStatus, string> = {
  accepted: "Meta recebeu o evento",
  rejected: "Meta rejeitou o envio",
  unavailable: "API indisponível ou limite atingido",
  inconclusive: "Resposta inconclusiva",
  skipped_pending: "Não enviado: pagamento pendente",
  skipped_test: "Não enviado: teste de funil",
  skipped_no_pixel: "Não enviado: sem pixel elegível neste dashboard",
  skipped_test_code: "Não enviado: código de teste ativo",
  skipped_invalid_pixel: "Não enviado: ID de pixel inválido",
};

function CapiHistory({ dashboardId }: { dashboardId: string | null }) {
  const [items, setItems] = useState<CapiHistoryItem[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!dashboardId) return;
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/integrations/capi-diagnostics?dashboardId=${encodeURIComponent(dashboardId)}`, {
      cache: "no-store", signal: controller.signal,
    }).then(async (res) => {
      const data = await res.json() as { ok?: boolean; results?: CapiHistoryItem[]; error?: string };
      if (cancelled) return;
      if (!res.ok || !data.ok || !Array.isArray(data.results)) {
        setError(data.error || "Falha ao consultar o histórico.");
      } else {
        setItems(data.results);
        setError("");
      }
    }).catch(() => {
      if (!cancelled) setError("Não foi possível consultar o histórico.");
    }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; controller.abort(); };
  }, [dashboardId, refresh]);

  return (
    <div className="lg:col-span-2">
      <Card>
        <CardHeader
          title="Histórico de envio à Meta (CAPI)"
          description="Respostas técnicas recebidas pela RRBFY ao processar novos webhooks. Esta consulta não envia nenhum evento."
          action={<Button variant="secondary" size="sm" disabled={loading || !dashboardId} onClick={() => { setLoading(true); setRefresh((n) => n + 1); }}><RefreshCw /> Atualizar</Button>}
        />
        <div className="space-y-3 p-5">
          <p className="text-xs text-muted">Somente Purchase aprovado é elegível. PageView, ViewContent, InitiateCheckout e desduplicação não são comprovados por este histórico. A aceitação técnica não confirma atribuição nem autorização para anúncios.</p>
          {!dashboardId ? <p className="text-xs text-muted">Selecione um dashboard.</p>
            : error ? <p className="text-xs text-negative" role="alert">{error}</p>
            : items.length === 0 ? <p className="rounded-lg border border-line p-4 text-xs text-muted">Nenhum registro novo até o momento. Os registros anteriores à atualização não aparecem aqui.</p>
            : <div className="divide-y divide-line overflow-hidden rounded-lg border border-line" aria-live="polite">
              {items.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div>
                    <p className="text-sm font-medium text-fg">{r.event}{r.pixelId ? ` · Pixel ${r.pixelId}` : ""}</p>
                    <p className="text-xs text-muted">{new Date(r.createdAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}{r.httpStatus !== undefined ? ` · HTTP ${r.httpStatus}` : ""}{r.metaCode !== undefined ? ` · Código Meta ${r.metaCode}` : ""}{r.eventsReceived !== undefined ? ` · Recebidos: ${r.eventsReceived}` : ""}</p>
                  </div>
                  <Badge tone={r.status === "accepted" ? "positive" : r.status === "rejected" ? "negative" : "warning"}>{capiLabels[r.status]}</Badge>
                </div>
              ))}
            </div>}
        </div>
      </Card>
    </div>
  );
}

export function TestsPanel({ dashboardId }: { dashboardId: string | null }) {
  const [trafficSource, setTrafficSource] = useState("meta");
  const [platform, setPlatform] = useState("hotmart");
  const [usesPixel, setUsesPixel] = useState(true);
  const [link, setLink] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [tests, setTests] = useState<TrackingTest[]>([]);
  const [loadingTests, setLoadingTests] = useState(true);
  const [selectedTest, setSelectedTest] = useState<TrackingTest | null>(null);

  async function fetchTests() {
    setLoadingTests(true);
    try {
      const qs = dashboardId ? `?dashboardId=${encodeURIComponent(dashboardId)}` : "";
      const res = await fetch(`/api/tests${qs}`, { cache: "no-store" });
      const json = (await res.json()) as { ok?: boolean; tests?: TrackingTest[] };
      if (json.ok && json.tests) {
        const list = json.tests;
        setTests(list);
        setSelectedTest((prev) =>
          prev ? list.find((t) => t.id === prev.id) ?? prev : null,
        );
      }
    } finally {
      setLoadingTests(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const qs = dashboardId ? `?dashboardId=${encodeURIComponent(dashboardId)}` : "";
    fetch(`/api/tests${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((json: { ok?: boolean; tests?: TrackingTest[] }) => {
        if (cancelled) return;
        if (json.ok && json.tests) setTests(json.tests);
        setLoadingTests(false);
      })
      .catch(() => {
        if (!cancelled) setLoadingTests(false);
      });
    return () => {
      cancelled = true;
    };
  }, [dashboardId]);

  const hasPending = tests.some((t) => t.status === "pending");

  useEffect(() => {
    if (!hasPending) return;
    let cancelled = false;
    const qs = dashboardId ? `?dashboardId=${encodeURIComponent(dashboardId)}` : "";
    const id = setInterval(() => {
      fetch(`/api/tests${qs}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((json: { ok?: boolean; tests?: TrackingTest[] }) => {
          if (cancelled || !json.ok || !json.tests) return;
          const list = json.tests;
          setTests(list);
          setSelectedTest((prev) =>
            prev ? list.find((t) => t.id === prev.id) ?? prev : null,
          );
        })
        .catch(() => null);
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [dashboardId, hasPending]);

  async function createTest(mode: "open" | "copy") {
    setError(null);
    if (!link.trim()) {
      setError("Cole o link da sua página de vendas para testar.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          traffic_source: trafficSource,
          platform,
          link: link.trim(),
          uses_pixel: usesPixel,
          dashboard_id: dashboardId,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        test?: TrackingTest;
      };
      if (!res.ok || !json.ok || !json.test) {
        setError(json.error ?? "Erro ao gerar teste.");
        return;
      }

      if (mode === "copy") {
        await navigator.clipboard.writeText(json.test.test_url);
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1800);
      } else {
        window.open(json.test.test_url, "_blank", "noopener,noreferrer");
      }

      await fetchTests();
    } finally {
      setCreating(false);
    }
  }

  function fmtDate(iso: string) {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(iso));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <CapiHistory key={dashboardId ?? "none"} dashboardId={dashboardId} />
      {/* Teste a integração */}
      <Card>
        <CardHeader
          title="Teste a integração"
          description="O teste correlaciona o pedido de teste com a origem de tráfego. Não confirma compra aprovada nem envio à Meta."
        />
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Fonte de Tráfego</label>
              <select
                className="input"
                value={trafficSource}
                onChange={(e) => setTrafficSource(e.target.value)}
              >
                <option value="meta">Meta</option>
                <option value="google">Google</option>
                <option value="tiktok">TikTok</option>
                <option value="kwai">Kwai</option>
                <option value="taboola">Taboola</option>
              </select>
            </div>
            <div>
              <label className="label">Plataforma</label>
              <select
                className="input"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                <option value="hotmart">Hotmart</option>
                <option value="kiwify">Kiwify</option>
                <option value="cakto">Cakto</option>
                <option value="kirvano">Kirvano</option>
                <option value="mercadopago">Mercado Pago</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
            <input
              type="checkbox"
              checked={usesPixel}
              onChange={(e) => setUsesPixel(e.target.checked)}
              className="size-4 accent-primary"
            />
            Utiliza o Pixel rrbfy?
          </label>

          <div>
            <label className="label">Link da Página de Vendas</label>
            <input
              className="input"
              placeholder="https://suapagina.com.br"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </div>

          {error && (
            <p className="rounded-lg border border-negative/30 bg-negative/10 px-3 py-2 text-xs text-negative">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={creating}
              onClick={() => createTest("copy")}
            >
              {copiedUrl ? <Check className="text-positive" /> : <Copy />}
              {copiedUrl ? "Link copiado!" : "Copiar"}
            </Button>
            <Button disabled={creating} onClick={() => createTest("open")}>
              {creating ? (
                <Loader2 className="animate-spin" />
              ) : (
                <ExternalLink />
              )}
              Testar
            </Button>
          </div>
        </div>
      </Card>

      {/* Últimos testes */}
      <Card>
        <CardHeader
          title="Últimos testes"
          description="Clique em um teste para ver o resultado detalhado"
          action={
            <div className="flex items-center gap-2">
              {hasPending && (
                <span className="inline-flex items-center gap-1 rounded-md border border-chart-amber/30 bg-chart-amber/10 px-2 py-1 text-[11px] font-medium text-chart-amber">
                  <Loader2 className="size-3 animate-spin" />
                  Verificando a cada 5s…
                </span>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={fetchTests}
                disabled={loadingTests}
              >
                <RefreshCw className={loadingTests ? "animate-spin" : ""} />
                Atualizar
              </Button>
            </div>
          }
        />
        <div className="p-5">
          {loadingTests ? (
            <div className="flex h-36 items-center justify-center">
              <Loader2 className="size-5 animate-spin text-muted" />
            </div>
          ) : tests.length === 0 ? (
            <div className="flex h-36 items-center justify-center text-center text-xs text-muted">
              Nenhum teste realizado ainda
            </div>
          ) : (
            <div className="divide-y divide-line overflow-hidden rounded-xl border border-line">
              {tests.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTest(t)}
                  className="flex w-full items-center justify-between gap-3 bg-elevated/30 px-4 py-3 text-left transition-colors hover:bg-elevated/60"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-medium text-fg">
                      <span className="uppercase text-xs text-muted">
                        {t.platform}
                      </span>
                      <span>
                        {t.status === "passed"
                          ? "Pedido de teste localizado"
                          : "Aguardando compra de teste"}
                      </span>
                    </p>
                    <p className="metric mt-0.5 truncate text-xs text-muted">
                      {fmtDate(t.created_at)}
                    </p>
                  </div>
                  <Badge
                    tone={t.status === "passed" ? "positive" : "warning"}
                  >
                    {t.status === "passed" ? (
                      <>
                        <CheckCircle2 className="size-3" /> Localizado
                      </>
                    ) : (
                      <>
                        <Clock className="size-3" /> Pendente
                      </>
                    )}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* Modal: Resultado do seu Teste de Funil */}
      {selectedTest && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="card w-full max-w-md animate-pop-in overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 className="text-base font-semibold text-fg">
                Resultado do seu Teste de Funil
              </h2>
              <button
                type="button"
                onClick={() => setSelectedTest(null)}
                className="grid size-8 place-items-center rounded-lg text-muted hover:bg-elevated hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="space-y-3 p-5 text-xs">
              <p className="text-muted">
                Plataforma:{" "}
                <strong className="uppercase text-fg">
                  {selectedTest.platform}
                </strong>
              </p>
              <p className="metric text-muted">
                Data do teste:{" "}
                <strong className="text-fg">
                  {fmtDate(selectedTest.created_at)}
                </strong>
              </p>
              {selectedTest.status === "passed" ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-positive/30 bg-positive/10 p-3 text-positive">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Pedido de teste localizado pela RRBFY. Isso não confirma pagamento aprovado, recebimento pela Meta ou elegibilidade para anúncios.
                  </span>
                </div>
              ) : (
                <div className="rounded-lg border border-chart-amber/30 bg-chart-amber/10 p-3 text-chart-amber">
                  Aguardando o webhook da compra de teste. Abra o link gerado, clique no botão de compra na sua página de vendas e gere um Pix/Boleto no checkout.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

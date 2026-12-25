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

type TrackingTest = {
  id: string;
  traffic_source: string;
  platform: string;
  test_url: string;
  status: "pending" | "passed" | "failed";
  details: Record<string, unknown>;
  created_at: string;
};

export function TestsPanel({ dashboardId }: { dashboardId: string | null }) {
  const [trafficSource, setTrafficSource] = useState("meta");
  const [platform, setPlatform] = useState("hotmart");
  const [usesPixel, setUsesPixel] = useState(true);
  const [link, setLink] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [trackedUrl,setTrackedUrl]=useState("");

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

  async function createTest(mode: "open" | "copy" | "tracked") {
    setError(null);
    setTrackedUrl("");
    if (!link.trim()) {
      setError("Cole o link da sua página de vendas para testar.");
      return;
    }
    if (mode === "tracked" && (!dashboardId || platform !== "hotmart" || !window.confirm("Registrar a URL do checkout e o agente deste navegador para o teste Hotmart? Nenhum pagamento será realizado automaticamente."))) return;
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

      if (mode === "tracked") {
        const captureRes=await fetch("/api/tests/checkout-context",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({testId:json.test.id,dashboardId,confirm:true})});
        const capture=await captureRes.json() as {ok?:boolean;checkoutUrl?:string;error?:string};
        if(!captureRes.ok || !capture.ok || !capture.checkoutUrl){setError(capture.error??"Não foi possível iniciar o teste rastreado.");await fetchTests();return;}
        setTrackedUrl(capture.checkoutUrl);
        window.open(capture.checkoutUrl,"_blank","noopener,noreferrer");
      } else if (mode === "copy") {
        await navigator.clipboard.writeText(json.test.test_url);
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1800);
      } else {
        window.open(json.test.test_url, "_blank", "noopener,noreferrer");
      }

      await fetchTests();
    } catch {
      setError("Falha ao preparar o teste. Verifique a lista antes de criar outro.");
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
      {/* Teste a integração */}
      <Card>
        <CardHeader
          title="Teste a integração"
          description="Siga do início do funil até o checkout e gere um pagamento (Pix ou Boleto). Se tudo estiver certo, o teste aparecerá validado ao lado."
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

          {trackedUrl && <p className="text-xs text-positive">Contexto registrado. <a className="underline" href={trackedUrl} target="_blank" rel="noopener noreferrer">Abrir checkout rastreado</a> se a nova aba não abriu.</p>}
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
            {platform === "hotmart" && <Button variant="secondary" disabled={creating} onClick={() => createTest("tracked")}>Testar checkout Hotmart com contexto</Button>}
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
                          ? "Teste com sucesso"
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
                        <CheckCircle2 className="size-3" /> Validado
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
              {Boolean(selectedTest.details?.checkout_context) && <p className="text-positive">Contexto do navegador registrado para teste.</p>}
              {selectedTest.status === "passed" ? (
                <div className="flex items-start gap-2.5 rounded-lg border border-positive/30 bg-positive/10 p-3 text-positive">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
                  <span>
                    Seu rastreamento foi validado com sucesso! Parabéns, tudo funcionou corretamente.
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

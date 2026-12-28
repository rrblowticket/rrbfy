import type { Metadata } from "next";
import { Suspense } from "react";
import { Activity, Radio } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { formatCurrency } from "@/lib/utils";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";

export const metadata: Metadata = {
  title: "Eventos",
  description: "Log de webhooks e eventos de conversão recebidos.",
};

type EventRow = {
  id: string;
  receivedAt: string;
  transaction: string;
  source: string;
  product: string;
  amount: string;
  type: string;
  origin: string;
  status: "processed" | "failed" | "ignored";
  error: string;
};

function strVal(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function summarizePayload(
  platform: string,
  payload: Record<string, unknown> | null | undefined,
) {
  const body = (payload ?? {}) as Record<string, unknown>;
  const p = platform.toLowerCase();

  if (p === "hotmart") {
    const data = (body.data ?? {}) as Record<string, unknown>;
    const purchase = (data.purchase ?? {}) as Record<string, unknown>;
    const product = (data.product ?? {}) as Record<string, unknown>;
    const price = (purchase.price ?? {}) as Record<string, unknown>;
    const payment = (purchase.payment ?? {}) as Record<string, unknown>;
    const origin = (purchase.origin ?? {}) as Record<string, unknown>;

    const tx = strVal(purchase.transaction) ?? strVal(body.id) ?? "—";
    const prod = strVal(product.name) ?? "—";
    const val = Number(price.value);
    const payType = strVal(payment.type) ?? "";
    const amount = Number.isFinite(val) && val > 0
      ? `${formatCurrency(val)}${payType ? ` · ${payType}` : ""}`
      : payType || "—";
    const orig = strVal(origin.sck) ?? strVal(origin.src) ?? strVal(origin.xcod) ?? "Sem origem";

    return { transaction: tx, product: prod, amount, origin: orig };
  }

  const data = (body.data ?? body) as Record<string, unknown>;
  const prodObj = (body.Product ?? data.product ?? {}) as Record<string, unknown>;
  const tracking = (body.TrackingParameters ?? body.utm ?? body.metadata ?? {}) as Record<string, unknown>;
  const tx =
    strVal(body.order_id) ??
    strVal(body.sale_id) ??
    strVal(data.id) ??
    strVal(body.id) ??
    "—";
  const prod = strVal(prodObj.product_name) ?? strVal(prodObj.name) ?? strVal(body.description) ?? "—";
  const rawVal = Number(body.amount ?? data.amount ?? body.total_price ?? body.transaction_amount);
  const amount = Number.isFinite(rawVal) && rawVal > 0 ? formatCurrency(rawVal) : "—";
  const orig =
    strVal(tracking.utm_source) ??
    strVal(tracking.sck) ??
    strVal(data.sck) ??
    "Sem origem";

  return { transaction: tx, product: prod, amount, origin: orig };
}

const columns: Column<EventRow>[] = [
  { key: "receivedAt", header: "Recebido em" },
  {
    key: "transaction",
    header: "Transação",
    render: (r) => <span className="metric font-mono text-xs text-fg">{r.transaction}</span>,
  },
  {
    key: "source",
    header: "Plataforma",
    render: (r) => <span className="uppercase text-xs font-medium">{r.source}</span>,
  },
  {
    key: "product",
    header: "Produto",
    render: (r) => (
      <span className="block max-w-[200px] truncate text-xs text-fg" title={r.product}>
        {r.product}
      </span>
    ),
  },
  {
    key: "amount",
    header: "Valor / Meio",
    render: (r) => <span className="metric text-xs text-muted">{r.amount}</span>,
  },
  { key: "type", header: "Evento" },
  {
    key: "origin",
    header: "Origem (UTM/SCK)",
    render: (r) => (
      <span className="block max-w-[180px] truncate font-mono text-[11px] text-muted" title={r.origin}>
        {r.origin}
      </span>
    ),
  },
  {
    key: "status",
    header: "Status",
    render: (r) => (
      <Badge
        tone={
          r.status === "processed"
            ? "positive"
            : r.status === "failed"
              ? "negative"
              : "neutral"
        }
      >
        {r.status === "processed"
          ? "Processado"
          : r.status === "failed"
            ? "Falhou"
            : "Ignorado"}
      </Badge>
    ),
  },
  {
    key: "error",
    header: "Detalhes",
    render: (r) => <span className="text-xs text-muted">{r.error || "OK"}</span>,
  },
];

async function EventosList() {
  let rows: EventRow[] = [];
  if (isSupabaseConfigured) {
    const supabase = await createClient();
    const { activeDashboardId } = await resolveActiveDashboard(supabase);
    const { data } = activeDashboardId ? await supabase
      .from("webhook_events")
      .select("id,platform,event_type,status,error_message,payload,created_at")
      .eq("dashboard_id", activeDashboardId)
      .order("created_at", { ascending: false })
      .limit(100) : { data: [] };

    rows = (data ?? []).map((e) => {
      const summary = summarizePayload(
        e.platform,
        e.payload as Record<string, unknown> | null | undefined,
      );
      return {
        id: e.id,
        receivedAt: new Intl.DateTimeFormat("pt-BR", {
          timeZone: "America/Sao_Paulo",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }).format(new Date(e.created_at)),
        transaction: summary.transaction,
        source: e.platform,
        product: summary.product,
        amount: summary.amount,
        type: e.event_type,
        origin: summary.origin,
        status: e.status as EventRow["status"],
        error: e.error_message ?? "",
      };
    });
  }

  return (
    <>
      {/* Mobile stacked cards (< md) */}
      <div className="space-y-2.5 md:hidden">
        {rows.length === 0 ? (
          <Card className="p-4">
            <EmptyState
              icon={Activity}
              title="Nenhum evento recebido"
              description="Assim que a Hotmart ou outro checkout enviar um webhook, ele aparecerá aqui com o status do processamento."
            />
          </Card>
        ) : (
          rows.map((r) => (
            <Card key={r.id} className="space-y-2 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-fg">
                    {r.type} · <span className="uppercase text-muted">{r.source}</span>
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-muted">{r.product}</p>
                </div>
                <Badge
                  tone={
                    r.status === "processed"
                      ? "positive"
                      : r.status === "failed"
                        ? "negative"
                        : "neutral"
                  }
                >
                  {r.status === "processed"
                    ? "Processado"
                    : r.status === "failed"
                      ? "Falhou"
                      : "Ignorado"}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2 text-[11px] text-muted">
                <span className="metric truncate font-mono">{r.transaction}</span>
                <span className="metric shrink-0 font-medium text-fg">{r.amount}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                <span className="truncate font-mono">{r.origin}</span>
                <span className="shrink-0">{r.receivedAt}</span>
              </div>
              {r.error && (
                <p className="rounded-lg bg-elevated/60 px-2 py-1 text-[11px] text-negative">
                  {r.error}
                </p>
              )}
            </Card>
          ))
        )}
      </div>

      {/* Desktop DataTable (md+) */}
      <Card className="hidden overflow-hidden md:block">
        <CardHeader title="Log de eventos" description="Últimos 100 eventos do dashboard selecionado" />
        <DataTable
          columns={columns}
          rows={rows}
          minWidth={1080}
          empty={
            <EmptyState
              icon={Activity}
              title="Nenhum evento recebido"
              description="Assim que a Hotmart ou outro checkout enviar um webhook, ele aparecerá aqui com o status do processamento."
            />
          }
        />
      </Card>
    </>
  );
}

export default function EventosPage() {
  return (
    <>
      <PageHeader
        title="Eventos"
        description="Acompanhe em tempo real cada webhook recebido e como ele foi processado."
        actions={
          <Badge tone="positive">
            <Radio className="size-3" /> Escutando eventos
          </Badge>
        }
      />
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl border border-line bg-surface" />}>
        <EventosList />
      </Suspense>
    </>
  );
}

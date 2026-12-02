import type { Metadata } from "next";
import { Suspense } from "react";
import { Activity, Radio } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const metadata: Metadata = {
  title: "Eventos",
  description: "Log de webhooks e eventos de conversão recebidos.",
};

type EventRow = {
  id: string;
  receivedAt: string;
  source: string;
  type: string;
  status: "processed" | "failed" | "ignored";
  error: string;
};

const columns: Column<EventRow>[] = [
  { key: "receivedAt", header: "Recebido em" },
  {
    key: "source",
    header: "Plataforma",
    render: (r) => <span className="uppercase text-xs font-medium">{r.source}</span>,
  },
  { key: "type", header: "Evento" },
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
    const { data } = await supabase
      .from("webhook_events")
      .select("id,platform,event_type,status,error_message,created_at")
      .order("created_at", { ascending: false })
      .limit(100);

    rows = (data ?? []).map((e) => ({
      id: e.id,
      receivedAt: new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }).format(new Date(e.created_at)),
      source: e.platform,
      type: e.event_type,
      status: e.status as EventRow["status"],
      error: e.error_message ?? "",
    }));
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader title="Log de eventos" description="Últimos 100 eventos recebidos" />
      <DataTable
        columns={columns}
        rows={rows}
        minWidth={720}
        empty={
          <EmptyState
            icon={Activity}
            title="Nenhum evento recebido"
            description="Assim que a Hotmart ou outro checkout enviar um webhook, ele aparecerá aqui com o status do processamento."
          />
        }
      />
    </Card>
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

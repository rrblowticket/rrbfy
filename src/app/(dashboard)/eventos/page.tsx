import type { Metadata } from "next";
import { Activity, Radio } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { SelectField } from "@/components/dashboard/filter-bar";

export const metadata: Metadata = {
  title: "Eventos",
  description: "Log de webhooks e eventos de conversão recebidos.",
};

type EventRow = { id: string; receivedAt: string; source: string; type: string; status: "processed" | "failed" | "ignored"; payloadSize: string };

const columns: Column<EventRow>[] = [
  { key: "receivedAt", header: "Recebido em" },
  { key: "source", header: "Origem" },
  { key: "type", header: "Evento" },
  {
    key: "status",
    header: "Status",
    render: (r) => (
      <Badge tone={r.status === "processed" ? "positive" : r.status === "failed" ? "negative" : "neutral"}>
        {r.status === "processed" ? "Processado" : r.status === "failed" ? "Falhou" : "Ignorado"}
      </Badge>
    ),
  },
  { key: "payloadSize", header: "Tamanho", numeric: true },
];

export default function EventosPage() {
  const rows: EventRow[] = [];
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
      <Card className="overflow-hidden">
        <CardHeader
          title="Log de eventos"
          description="Últimos 30 dias"
          action={
            <SelectField
              id="events-type"
              label="Tipo de evento"
              options={[
                { value: "all", label: "Todos os eventos" },
                { value: "purchase_approved", label: "Compra aprovada" },
                { value: "purchase_pending", label: "Compra pendente" },
                { value: "refund", label: "Reembolso" },
                { value: "chargeback", label: "Chargeback" },
              ]}
            />
          }
        />
        <DataTable
          columns={columns}
          rows={rows}
          minWidth={720}
          empty={<EmptyState icon={Activity} title="Nenhum evento recebido" description="Assim que um checkout enviar um webhook, ele aparecerá aqui com o status do processamento." />}
        />
      </Card>
    </>
  );
}

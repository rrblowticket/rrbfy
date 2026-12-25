import type { Metadata } from "next";
import { Suspense } from "react";
import { ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { resolveActiveDashboard } from "@/lib/data/active-dashboard";
import {
  isSyntheticWebhookSmokeTestOrder,
} from "@/lib/webhooks/normalize";
import { formatCurrency } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pedidos",
  description: "Todos os pedidos recebidos com status e atribuição de campanha.",
};

type OrderStatus = "approved" | "pending" | "refunded" | "disputed" | "chargeback" | "refused";
type OrderRow = {
  id: string;
  date: string;
  externalId: string;
  platform: string;
  product: string;
  payment: string;
  status: OrderStatus;
  utmSource: string;
  campaign: string;
  amount: number;
};

const STATUS: Record<
  OrderStatus,
  { label: string; tone: "positive" | "warning" | "negative" | "lilac" | "neutral" }
> = {
  approved: { label: "Aprovado", tone: "positive" },
  pending: { label: "Pendente", tone: "warning" },
  refunded: { label: "Reembolsado", tone: "lilac" },
  disputed: { label: "Em disputa / reembolso solicitado", tone: "warning" },
  chargeback: { label: "Chargeback", tone: "negative" },
  refused: { label: "Recusado", tone: "neutral" },
};

const PAYMENT_LABEL: Record<string, string> = {
  pix: "Pix",
  credit_card: "Cartão",
  debit_card: "Débito",
  boleto: "Boleto",
  other: "Outro",
};

const columns: Column<OrderRow>[] = [
  { key: "date", header: "Data" },
  {
    key: "externalId",
    header: "Pedido",
    render: (r) => <span className="metric font-mono text-xs">{r.externalId}</span>,
  },
  {
    key: "platform",
    header: "Plataforma",
    render: (r) => <span className="uppercase text-xs text-muted">{r.platform}</span>,
  },
  { key: "product", header: "Produto" },
  { key: "payment", header: "Pagamento" },
  {
    key: "status",
    header: "Status",
    render: (r) => (
      <Badge tone={STATUS[r.status]?.tone ?? "neutral"}>
        {STATUS[r.status]?.label ?? r.status}
      </Badge>
    ),
  },
  { key: "utmSource", header: "Origem" },
  { key: "campaign", header: "Campanha" },
  {
    key: "amount",
    header: "Valor Líq.",
    numeric: true,
    render: (r) => formatCurrency(r.amount),
  },
];

type RawPedido = {
  id: string;
  external_order_id: string;
  platform: string;
  product_name: string;
  status: string;
  payment_method: string;
  gross_amount: number;
  net_amount: number;
  utm_source: string | null;
  utm_campaign: string | null;
  utm_term?: string | null;
  sck?: string | null;
  xcod?: string | null;
  created_at: string;
  dashboard_id?: string | null;
};

async function PedidosList() {
  let rows: OrderRow[] = [];
  if (isSupabaseConfigured) {
    const supabase = await createClient();
    const { activeDashboardId } =
      await resolveActiveDashboard(supabase);

    const ordersRes = activeDashboardId ? await supabase
      .from("sales_orders")
      .select("id,external_order_id,platform,product_name,status,payment_method,gross_amount,net_amount,utm_source,utm_campaign,utm_medium,utm_content,utm_term,sck,xcod,created_at,dashboard_id")
      .eq("dashboard_id", activeDashboardId)
      .order("created_at", { ascending: false })
      .limit(120) : { data: [] };
    const filtered = ((ordersRes.data ?? []) as unknown as RawPedido[])
      .filter((o) => o.dashboard_id === activeDashboardId && !isSyntheticWebhookSmokeTestOrder(o));

    rows = filtered.map((o) => ({
      id: o.id,
      date: new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(o.created_at)),
      externalId: o.external_order_id,
      platform: o.platform,
      product: o.product_name,
      payment: PAYMENT_LABEL[o.payment_method] ?? o.payment_method,
      status: o.status as OrderStatus,
      utmSource: o.utm_source ?? "—",
      campaign: o.utm_campaign ?? "—",
      amount: Number(o.net_amount ?? 0),
    }));
  }

  return (
    <Card className="overflow-hidden">
      <DataTable
        columns={columns}
        rows={rows}
        minWidth={1050}
        empty={
          <EmptyState
            icon={ShoppingCart}
            title="Nenhum pedido recebido"
            description="Conecte um webhook em Integrações para começar a receber pedidos em tempo real."
          />
        }
      />
    </Card>
  );
}

export default function PedidosPage() {
  return (
    <>
      <PageHeader
        title="Pedidos"
        description="Pedidos recebidos dos seus checkouts (Hotmart, Kiwify, Cakto, Kirvano, Mercado Pago), já atribuídos às UTMs."
      />
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl border border-line bg-surface" />}>
        <PedidosList />
      </Suspense>
    </>
  );
}

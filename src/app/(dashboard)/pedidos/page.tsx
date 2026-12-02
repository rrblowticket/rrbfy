import type { Metadata } from "next";
import { Search, ShoppingCart } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, Badge } from "@/components/ui/card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterBar, SelectField } from "@/components/dashboard/filter-bar";
import { formatCurrency } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Pedidos",
  description: "Todos os pedidos recebidos com status e atribuição de campanha.",
};

type OrderStatus = "approved" | "pending" | "refunded" | "chargeback";
type Order = {
  id: string;
  date: string;
  customer: string;
  product: string;
  payment: string;
  status: OrderStatus;
  utmSource: string;
  campaign: string;
  amount: number;
};

const STATUS: Record<OrderStatus, { label: string; tone: "positive" | "warning" | "negative" | "lilac" }> = {
  approved: { label: "Aprovado", tone: "positive" },
  pending: { label: "Pendente", tone: "warning" },
  refunded: { label: "Reembolsado", tone: "lilac" },
  chargeback: { label: "Chargeback", tone: "negative" },
};

const columns: Column<Order>[] = [
  { key: "date", header: "Data" },
  { key: "id", header: "Pedido", render: (r) => <span className="metric font-mono text-xs">{r.id}</span> },
  { key: "customer", header: "Cliente" },
  { key: "product", header: "Produto" },
  { key: "payment", header: "Pagamento" },
  { key: "status", header: "Status", render: (r) => <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge> },
  { key: "utmSource", header: "Origem" },
  { key: "campaign", header: "Campanha" },
  { key: "amount", header: "Valor", numeric: true, render: (r) => formatCurrency(r.amount) },
];

export default function PedidosPage() {
  const rows: Order[] = [];
  return (
    <>
      <PageHeader title="Pedidos" description="Pedidos recebidos dos seus checkouts, já atribuídos à origem do tráfego." />
      <FilterBar>
        <SelectField
          id="orders-status"
          label="Status"
          options={[
            { value: "all", label: "Todos os status" },
            ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })),
          ]}
        />
        <SelectField
          id="orders-payment"
          label="Pagamento"
          options={[
            { value: "all", label: "Todos os pagamentos" },
            { value: "pix", label: "Pix" },
            { value: "card", label: "Cartão" },
            { value: "boleto", label: "Boleto" },
          ]}
        />
      </FilterBar>
      <Card className="overflow-hidden">
        <div className="border-b border-line p-3">
          <label className="relative block sm:w-80">
            <span className="sr-only">Buscar pedido</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <input id="orders-search" placeholder="Buscar por pedido, cliente ou e-mail" className="input h-8 pl-9 text-xs" />
          </label>
        </div>
        <DataTable
          columns={columns}
          rows={rows}
          minWidth={1100}
          empty={<EmptyState icon={ShoppingCart} title="Nenhum pedido recebido" description="Conecte um checkout em Integrações para começar a receber pedidos via webhook." />}
        />
      </Card>
    </>
  );
}

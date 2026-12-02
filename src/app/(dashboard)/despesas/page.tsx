import type { Metadata } from "next";
import { CalendarClock, Plus, Receipt, Repeat, Wallet } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MetricCard } from "@/components/ui/metric-card";
import { DataTable, type Column } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { formatCurrency } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Despesas",
  description: "Registre despesas fixas e variáveis para calcular o lucro real.",
};

type Expense = { id: string; description: string; category: string; recurrence: string; date: string; amount: number };

const columns: Column<Expense>[] = [
  { key: "description", header: "Descrição" },
  { key: "category", header: "Categoria" },
  { key: "recurrence", header: "Recorrência" },
  { key: "date", header: "Data" },
  { key: "amount", header: "Valor", numeric: true, render: (r) => formatCurrency(r.amount) },
];

export default function DespesasPage() {
  const rows: Expense[] = [];
  return (
    <>
      <PageHeader
        title="Despesas"
        description="Ferramentas, equipe, criativos e outros custos entram no cálculo do lucro do dashboard."
        actions={<Button disabled><Plus /> Nova despesa</Button>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MetricCard label="Total no período" value={formatCurrency(0)} icon={Wallet} tone="negative" />
        <MetricCard label="Despesas fixas" value={formatCurrency(0)} icon={Repeat} tone="primary" />
        <MetricCard label="Despesas variáveis" value={formatCurrency(0)} icon={Receipt} tone="warning" />
        <MetricCard label="Próximo vencimento" value="—" icon={CalendarClock} tone="lilac" />
      </div>
      <Card className="overflow-hidden">
        <CardHeader title="Lançamentos" />
        <DataTable
          columns={columns}
          rows={rows}
          minWidth={720}
          empty={<EmptyState icon={Receipt} title="Nenhuma despesa lançada" description="Adicione despesas recorrentes ou pontuais para ver seu lucro líquido real." />}
        />
      </Card>
    </>
  );
}

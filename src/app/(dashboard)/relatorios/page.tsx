import type { Metadata } from "next";
import { CalendarDays, FileChartColumn, FileSpreadsheet, Link2, Megaphone, Package } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Relatórios",
  description: "Relatórios de desempenho por dia, campanha, UTM e produto.",
};

const REPORTS = [
  { icon: CalendarDays, title: "Diário", description: "Faturamento, gastos e lucro dia a dia." },
  { icon: Megaphone, title: "Por campanha", description: "Ranking de campanhas por lucro e ROAS." },
  { icon: Link2, title: "Por UTM", description: "Vendas agrupadas por source, medium e content." },
  { icon: Package, title: "Por produto", description: "Margem e CPA de cada produto vendido." },
];

export default function RelatoriosPage() {
  return (
    <>
      <PageHeader title="Relatórios" description="Gere e exporte relatórios do dashboard selecionado." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {REPORTS.map((r) => (
          <button
            key={r.title}
            type="button"
            disabled
            className="card group flex flex-col items-start p-4 text-left transition-colors hover:border-primary/50 disabled:cursor-not-allowed"
          >
            <span className="grid size-9 place-items-center rounded-lg bg-primary/15">
              <r.icon className="size-4 text-[#93B4FB]" />
            </span>
            <span className="mt-3 text-sm font-semibold text-fg">{r.title}</span>
            <span className="mt-0.5 text-xs text-muted">{r.description}</span>
          </button>
        ))}
      </div>
      <Card>
        <CardHeader title="Relatórios gerados" action={<FileSpreadsheet className="size-4 text-muted" />} />
        <EmptyState icon={FileChartColumn} title="Nenhum relatório gerado" description="Os relatórios ficarão disponíveis assim que houver dados de campanhas e vendas." />
      </Card>
    </>
  );
}

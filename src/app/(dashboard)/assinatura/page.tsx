import type { Metadata } from "next";
import { Check, Infinity as InfinityIcon, Receipt } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Assinatura",
  description: "Detalhes do plano rrbfy e histórico de faturas.",
};

const INCLUDED = [
  "Dashboards ilimitados",
  "Contas de anúncio ilimitadas",
  "Campanhas, conjuntos e anúncios ilimitados",
  "Regras de automação ilimitadas",
  "Todas as integrações e webhooks inclusos",
  "Múltiplos usuários sem custo adicional",
];

export default function AssinaturaPage() {
  return (
    <>
      <PageHeader title="Assinatura" description="Seu plano atual e histórico de cobranças." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Plano atual"
            action={<Badge tone="positive">Ativo</Badge>}
          />
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-elevated/50 p-5">
              <div className="flex items-center gap-3.5">
                <span className="grid size-11 place-items-center rounded-xl bg-positive/12">
                  <InfinityIcon className="size-6 text-positive-bright" />
                </span>
                <div>
                  <h3 className="text-base font-semibold text-fg">rrbfy Ilimitado</h3>
                  <p className="text-xs text-muted">Sistema próprio — sem tetos de uso</p>
                </div>
              </div>
              <p className="metric text-2xl font-semibold text-positive-bright">Ilimitado</p>
            </div>
            <ul className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {INCLUDED.map((item) => (
                <li key={item} className="flex items-center gap-2 text-sm text-muted">
                  <Check className="size-4 shrink-0 text-positive" /> {item}
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <Card>
          <CardHeader title="Histórico de faturas" />
          <EmptyState icon={Receipt} title="Nenhuma fatura" description="Seu plano não possui cobranças registradas." />
        </Card>
      </div>
    </>
  );
}

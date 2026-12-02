import type { Metadata } from "next";
import { CircleDollarSign, Gift, Percent, Users } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { MetricCard } from "@/components/ui/metric-card";
import { formatCurrency, formatInteger } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Indique e Ganhe 10%",
  description: "Compartilhe o rrbfy e ganhe 10% de comissão recorrente.",
};

export default function IndiquePage() {
  return (
    <>
      <PageHeader
        title="Indique e Ganhe 10%"
        description="Ganhe 10% de comissão recorrente sobre cada indicação ativa."
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <MetricCard label="Indicados ativos" value={formatInteger(0)} icon={Users} tone="primary" />
        <MetricCard label="Comissão" value="10%" icon={Percent} tone="positive" />
        <MetricCard label="Saldo disponível" value={formatCurrency(0)} icon={CircleDollarSign} tone="positive" className="col-span-2 lg:col-span-1" />
      </div>
      <Card>
        <CardHeader title="Seu link de indicação" />
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2.5 rounded-lg border border-line bg-app px-3.5 py-2.5 text-sm text-muted">
            <Gift className="size-4 shrink-0 text-positive-bright" />
            <span className="truncate font-mono text-xs">Link de indicação disponível após ativar o programa de afiliados.</span>
          </div>
        </div>
      </Card>
    </>
  );
}

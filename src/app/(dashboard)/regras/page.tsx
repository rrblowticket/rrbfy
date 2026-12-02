import type { Metadata } from "next";
import { ArrowRight, Pause, Play, Plus, TrendingDown, Wallet, Workflow } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Regras",
  description: "Automatize pausas, ativações e ajustes de orçamento com base em métricas.",
};

const TEMPLATES = [
  {
    icon: Pause,
    tone: "negative" as const,
    title: "Pausar campanha com ROAS baixo",
    when: "ROAS < 1,0 e Gastos > R$ 100 hoje",
    then: "Pausar campanha",
  },
  {
    icon: TrendingDown,
    tone: "warning" as const,
    title: "Pausar anúncio sem vendas",
    when: "Vendas = 0 e Gastos > 2x CPA alvo",
    then: "Pausar anúncio",
  },
  {
    icon: Wallet,
    tone: "positive" as const,
    title: "Escalar orçamento vencedor",
    when: "ROAS > 2,5 e Vendas ≥ 5 hoje",
    then: "Aumentar orçamento em 20%",
  },
  {
    icon: Play,
    tone: "primary" as const,
    title: "Reativar à meia-noite",
    when: "Todos os dias às 00:00",
    then: "Ativar conjuntos pausados por regra",
  },
];

export default function RegrasPage() {
  return (
    <>
      <PageHeader
        title="Regras"
        description="Crie automações ilimitadas que agem nas suas campanhas com base em vendas reais, não apenas no pixel."
        actions={
          <Button disabled>
            <Plus /> Nova regra
          </Button>
        }
      />

      <Card className="mb-4">
        <CardHeader title="Modelos prontos" description="Comece a partir de uma estratégia comum." />
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {TEMPLATES.map((t) => (
            <div key={t.title} className="rounded-lg border border-line bg-elevated/40 p-4 transition-colors hover:border-[#36414f]">
              <Badge tone={t.tone}>
                <t.icon className="size-3" /> {t.then}
              </Badge>
              <h3 className="mt-3 text-sm font-semibold text-fg">{t.title}</h3>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                <span className="font-medium text-fg/80">SE</span> {t.when}
              </p>
              <button type="button" disabled className="mt-3 flex items-center gap-1 text-xs font-medium text-primary disabled:opacity-60">
                Usar modelo <ArrowRight className="size-3" />
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHeader title="Minhas regras" description="0 regras ativas" />
        <EmptyState
          icon={Workflow}
          title="Nenhuma regra criada"
          description="As regras serão executadas automaticamente assim que suas contas de anúncio estiverem conectadas."
        />
      </Card>
    </>
  );
}

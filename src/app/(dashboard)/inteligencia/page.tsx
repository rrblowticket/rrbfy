import type { Metadata } from "next";
import { Suspense } from "react";
import { BrainCircuit } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { IntelligenceView } from "@/components/intelligence/intelligence-view";

export const metadata: Metadata = {
  title: "Inteligência de Campanhas",
  description:
    "Configuração financeira, linha de base Low Ticket e catálogo centralizado de métricas por oferta.",
};

function IntelligenceSkeleton() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-label="Carregando Inteligência">
      <div className="h-14 rounded-xl border border-line bg-surface" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border border-line bg-surface" />
        ))}
      </div>
      <div className="h-96 rounded-xl border border-line bg-surface" />
    </div>
  );
}

export default function InteligenciaPage() {
  return (
    <>
      <PageHeader
        title="Inteligência de Campanhas"
        description="Configure parâmetros financeiros, metas personalizadas e a linha de base Low Ticket de cada oferta. Etapa 01: fundação analítica (sem alterações automáticas em campanhas)."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/12 px-2.5 py-1 text-xs font-medium text-[#93B4FB]">
            <BrainCircuit className="size-3.5" />
            Etapa 01 · Fundação
          </span>
        }
      />
      <Suspense fallback={<IntelligenceSkeleton />}>
        <IntelligenceView />
      </Suspense>
    </>
  );
}

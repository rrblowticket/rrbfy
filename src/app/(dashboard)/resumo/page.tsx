import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plug } from "lucide-react";
import { buttonClasses } from "@/components/ui/button";
import { ResumoFilterBar } from "@/components/resumo/resumo-filters";
import { ResumoBoard, ResumoEditBanner } from "@/components/resumo/resumo-board";
import { getResumoData, resolveResumoFilters } from "@/lib/data/resumo";

export const metadata: Metadata = {
  title: "Resumo",
  description:
    "Visão geral de faturamento líquido, gastos com anúncios, lucro, ROAS e funil de vendas.",
};

async function ResumoContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParamsPromise;
  const filters = resolveResumoFilters(rawParams);
  const data = await getResumoData(filters);

  return (
    <>
      <ResumoEditBanner />
      <ResumoFilterBar filters={filters} options={data.filterOptions} />

      {!data.hasAnyData && (
        <div className="mb-5 flex flex-col items-start justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-medium text-fg">
              Nenhum dado registrado para os filtros selecionados
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Conecte uma conta Meta Ads ou configure um webhook de checkout para acompanhar suas métricas em tempo real.
            </p>
          </div>
          <Link
            href="/integracoes"
            className={buttonClasses({ variant: "primary", size: "sm" })}
          >
            <Plug /> Configurar integrações
          </Link>
        </div>
      )}

      <ResumoBoard data={data} />
    </>
  );
}

function ResumoSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-32 rounded-xl border border-line bg-surface" />
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-22 rounded-xl sm:h-26 border border-line bg-surface" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="h-80 rounded-xl border border-line bg-surface" />
        <div className="h-80 rounded-xl border border-line bg-surface" />
      </div>
    </div>
  );
}

export default function ResumoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<ResumoSkeleton />}>
      <ResumoContent searchParamsPromise={searchParams} />
    </Suspense>
  );
}

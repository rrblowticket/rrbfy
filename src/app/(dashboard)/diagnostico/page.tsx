import type { Metadata } from "next";
import { Suspense } from "react";
import { DiagnosticoView } from "@/components/diagnostico/diagnostico-view";
import {
  getDiagnosticoData,
  resolveDiagnosticoFilters,
} from "@/lib/data/diagnostico";

export const metadata: Metadata = {
  title: "Diagnóstico",
  description:
    "Diagnóstico completo e consultivo de funil Meta Ads + Hotmart, economia unitária, atribuição em 3 visões e testes de criativos.",
};

async function DiagnosticoContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const rawParams = await searchParamsPromise;
  const filters = resolveDiagnosticoFilters(rawParams);
  const data = await getDiagnosticoData(filters);

  return <DiagnosticoView data={data} />;
}

function DiagnosticoSkeleton() {
  return (
    <div className="animate-pulse space-y-4">
      <div className="h-28 rounded-xl border border-line bg-surface" />
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="h-44 rounded-xl border border-line bg-surface xl:col-span-7" />
        <div className="h-44 rounded-xl border border-line bg-surface xl:col-span-5" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl border border-line bg-surface" />
        ))}
      </div>
      <div className="h-80 rounded-xl border border-line bg-surface" />
    </div>
  );
}

export default function DiagnosticoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DiagnosticoSkeleton />}>
      <DiagnosticoContent searchParamsPromise={searchParams} />
    </Suspense>
  );
}

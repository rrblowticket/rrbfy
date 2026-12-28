import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { isIntelligenceDemoPreview } from "@/lib/homologacao/intelligence-demo";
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

  return <>
    {isIntelligenceDemoPreview(process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF)&&
      <div className="mb-3 rounded-xl border border-line bg-surface p-3 text-xs text-muted">
        <Link href="/diagnostico/homologacao" className="font-semibold text-primary hover:underline">Testar Inteligência com dados fictícios</Link>
        {" · Sem gravar configurações nem conectar campanhas reais."}
      </div>}
    <DiagnosticoView data={data} />
  </>;
}

export function DiagnosticoSkeleton() {
  return (
    <div
      className="animate-pulse space-y-3"
      aria-busy="true"
      aria-label="Carregando diagnóstico por criativo"
    >
      <div className="h-10 w-72 rounded-lg bg-elevated" />
      <div className="h-16 rounded-xl border border-line bg-surface" />
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-20 rounded-xl border border-line bg-surface" />
        ))}
      </div>
      <div className="h-16 rounded-xl border border-line bg-surface" />
      <div className="h-64 rounded-xl border border-line bg-surface" />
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


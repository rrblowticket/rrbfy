import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { isMobileDemoPreview } from "@/lib/homologacao/mobile-demo";
import { MetaView } from "@/components/meta/meta-view";
import { getMetaPageData, resolveMetaFilters } from "@/lib/data/meta";

export const metadata: Metadata = {
  title: "Meta",
  description:
    "Contas, campanhas, conjuntos e anúncios do Meta Ads com vendas atribuídas, CPA, lucro, ROAS e métricas de tráfego.",
};

async function MetaContent({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParamsPromise;
  const filters = resolveMetaFilters(raw);
  const data = await getMetaPageData(filters);
  return <>
    {isMobileDemoPreview(process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF) && (
      <Link href="/meta/homologacao" className="mb-3 flex min-h-11 items-center justify-center rounded-xl border border-chart-amber/40 bg-chart-amber/10 px-3 text-xs font-semibold text-chart-amber">
        Abrir demonstração mobile (dados fictícios)
      </Link>
    )}
    <MetaView data={data} />
  </>;
}

function MetaSkeleton() {
  return (
    <div className="animate-pulse space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="h-11 rounded-t-lg border border-line bg-surface" />
        <div className="h-11 rounded-t-lg border border-line bg-surface" />
        <div className="h-11 rounded-t-lg border border-line bg-surface" />
        <div className="h-11 rounded-t-lg border border-line bg-surface" />
      </div>
      <div className="h-10 rounded-md border border-line bg-surface" />
      <div className="h-20 rounded-md border border-line bg-surface" />
      <div className="h-80 rounded-lg border border-line bg-surface" />
    </div>
  );
}

export default function MetaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<MetaSkeleton />}>
      <MetaContent searchParamsPromise={searchParams} />
    </Suspense>
  );
}


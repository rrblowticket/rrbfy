import type { Metadata } from "next";
import { Suspense } from "react";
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
  return <MetaView data={data} />;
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

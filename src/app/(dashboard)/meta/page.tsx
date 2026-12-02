import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui/page-header";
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
    <div className="animate-pulse space-y-4">
      <div className="h-10 rounded-xl border border-line bg-surface" />
      <div className="h-28 rounded-xl border border-line bg-surface" />
      <div className="h-96 rounded-xl border border-line bg-surface" />
    </div>
  );
}

export default function MetaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <>
      <PageHeader
        title="Meta Ads"
        description="Gerencie contas, campanhas, conjuntos e anúncios com atribuição automática de vendas por UTM."
      />
      <Suspense fallback={<MetaSkeleton />}>
        <MetaContent searchParamsPromise={searchParams} />
      </Suspense>
    </>
  );
}

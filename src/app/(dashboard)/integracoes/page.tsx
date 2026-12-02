import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { IntegrationsWizard } from "@/components/integracoes/integrations-wizard";

export const metadata: Metadata = {
  title: "Integrações",
  description:
    "Configure Meta Ads, Webhooks (Hotmart, Kiwify, Kirvano, Cakto, Mercado Pago), Scripts V3, UTMs e Pixels CAPI.",
};

export default function IntegracoesPage() {
  return (
    <>
      <PageHeader
        title="Integrações"
        description="Siga o assistente para conectar suas contas Meta Ads, webhooks de vendas, scripts V3, UTMs e Pixels."
      />
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl border border-line bg-surface" />}>
        <IntegrationsWizard />
      </Suspense>
    </>
  );
}

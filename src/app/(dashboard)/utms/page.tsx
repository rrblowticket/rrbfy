import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { UtmBuilder } from "./utm-builder";

export const metadata: Metadata = {
  title: "UTMs",
  description: "Gere links rastreáveis e parâmetros UTM padronizados por plataforma.",
};

export default function UtmsPage() {
  return (
    <>
      <PageHeader
        title="UTMs"
        description="Padronize seus parâmetros para que cada venda seja atribuída à campanha, conjunto e anúncio corretos."
      />
      <UtmBuilder />
    </>
  );
}

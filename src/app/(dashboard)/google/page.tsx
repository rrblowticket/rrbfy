import type { Metadata } from "next";
import { PlatformPage } from "@/components/dashboard/platform-page";

export const metadata: Metadata = {
  title: "Google",
  description: "Campanhas, conjuntos e anúncios do Google com vendas atribuídas, CPA, lucro e ROAS.",
};

export default function GooglePage() {
  return <PlatformPage platform="google" />;
}

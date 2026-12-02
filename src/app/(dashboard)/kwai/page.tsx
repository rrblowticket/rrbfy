import type { Metadata } from "next";
import { PlatformPage } from "@/components/dashboard/platform-page";

export const metadata: Metadata = {
  title: "Kwai",
  description: "Campanhas, conjuntos e anúncios do Kwai com vendas atribuídas, CPA, lucro e ROAS.",
};

export default function KwaiPage() {
  return <PlatformPage platform="kwai" />;
}

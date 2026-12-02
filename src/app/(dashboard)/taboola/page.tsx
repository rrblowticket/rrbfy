import type { Metadata } from "next";
import { PlatformPage } from "@/components/dashboard/platform-page";

export const metadata: Metadata = {
  title: "Taboola",
  description: "Campanhas, conjuntos e anúncios do Taboola com vendas atribuídas, CPA, lucro e ROAS.",
};

export default function TaboolaPage() {
  return <PlatformPage platform="taboola" />;
}

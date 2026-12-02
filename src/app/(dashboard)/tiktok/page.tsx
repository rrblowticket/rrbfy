import type { Metadata } from "next";
import { PlatformPage } from "@/components/dashboard/platform-page";

export const metadata: Metadata = {
  title: "TikTok",
  description: "Campanhas, conjuntos e anúncios do TikTok com vendas atribuídas, CPA, lucro e ROAS.",
};

export default function TikTokPage() {
  return <PlatformPage platform="tiktok" />;
}

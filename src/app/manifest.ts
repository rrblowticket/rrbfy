import type { MetadataRoute } from "next";

/**
 * Web App Manifest for installable mobile experience (no Service Worker
 * caching authenticated data, preventing cross-user exposure or stale metrics).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RRBfy — Gestão de Tráfego Pago",
    short_name: "RRBfy",
    description:
      "Acompanhe e gerencie campanhas Meta Ads, pedidos, métricas e eventos em tempo real.",
    start_url: "/resumo",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0b0f19",
    theme_color: "#0b0f19",
    lang: "pt-BR",
  };
}

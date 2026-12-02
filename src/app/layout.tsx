import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "rrbfy — Rastreamento de tráfego pago",
    template: "%s | rrbfy",
  },
  description:
    "rrbfy: dashboard de rastreamento de tráfego pago e atribuição de vendas. Meta, Google, Kwai, TikTok e Taboola em um só lugar.",
};

export const viewport: Viewport = {
  themeColor: "#0B0F19",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${inter.variable} h-full antialiased`}>
      <body className="min-h-full bg-app text-fg">{children}</body>
    </html>
  );
}

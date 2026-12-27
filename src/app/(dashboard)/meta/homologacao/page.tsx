import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isMobileDemoPreview } from "@/lib/homologacao/mobile-demo";
import { MetaDemoView } from "@/components/meta/mobile/meta-demo-view";

export const metadata: Metadata = {
  title:"Homologação Mobile · Meta Ads",
  robots:{index:false,follow:false},
};

async function PreviewOnly() {
  await connection();
  if (!isMobileDemoPreview(process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF)) notFound();
  await getCurrentUser();
  return <MetaDemoView />;
}

export default function MetaDemoPage() {
  return <Suspense fallback={<div className="rounded-xl border border-line bg-surface p-4 text-sm text-muted">Carregando simulação…</div>}><PreviewOnly /></Suspense>;
}

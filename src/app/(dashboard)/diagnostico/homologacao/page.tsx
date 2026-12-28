import type { Metadata } from "next";
import { Suspense } from "react";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { isIntelligenceDemoPreview } from "@/lib/homologacao/intelligence-demo";
import { DiagnosticoIntelligenceDemo } from "@/components/diagnostico/diagnostico-intelligence-demo";

export const metadata:Metadata={title:"Homologação · Inteligência",robots:{index:false,follow:false}};
async function PreviewOnly(){
  await connection();
  if(!isIntelligenceDemoPreview(process.env.VERCEL_ENV,process.env.VERCEL_GIT_COMMIT_REF)) notFound();
  await getCurrentUser();
  return <DiagnosticoIntelligenceDemo/>;
}
export default function Page(){
  return <Suspense fallback={<p className="text-sm text-muted">Carregando simulação…</p>}><PreviewOnly/></Suspense>;
}

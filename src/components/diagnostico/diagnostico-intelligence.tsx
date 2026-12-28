"use client";

import { useState } from "react";
import { Activity, ChevronDown, ChevronUp, SlidersHorizontal } from "lucide-react";
import { Badge, Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { METRIC_CATALOG, STAGE_NAMES, type MetricStage } from "@/lib/diagnostico/metric-catalog";
import { STATUS_LABELS, formatIntelligenceValue, type CampaignIntelligence, type IntelligenceMetric } from "@/lib/diagnostico/intelligence";
import type { MetricStatus } from "@/lib/diagnostico/intelligence-config";
import type { DecisionResult } from "@/lib/diagnostico/decision/decision-engine";
import { DiagnosticoDecisionCard } from "./diagnostico-decision-card";
const TONES: Record<MetricStatus,"positive"|"warning"|"negative"|"neutral"|"lilac"> = {
  healthy:"positive",attention:"warning",critical:"negative",undefined:"neutral",insufficient:"lilac",missing:"neutral",informational:"neutral",
};
const STAGES = Object.keys(STAGE_NAMES) as MetricStage[];

function MetricCard({ metric }: {metric:IntelligenceMetric}) {
  const def=METRIC_CATALOG[metric.id];
  return <details className="group min-w-0 rounded-xl border border-line bg-elevated/25 p-2.5">
    <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
      <div className="flex min-w-0 items-start justify-between gap-1">
        <span className="break-words text-xs font-semibold text-fg">{def.shortName}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted group-open:rotate-180" aria-hidden="true"/>
      </div>
      <p className="mt-1 break-words text-[11px] text-muted">{def.name}</p>
      <p className="metric mt-1 break-words text-lg font-bold text-fg">{formatIntelligenceValue(metric.value,def.unit)}</p>
      <Badge tone={TONES[metric.status]} className="mt-1 max-w-full whitespace-normal">{STATUS_LABELS[metric.status]}</Badge>
      <p className="mt-1.5 break-words text-[11px] leading-relaxed text-muted">{metric.reason}</p>
    </summary>
    <div className="mt-2 space-y-1.5 border-t border-line pt-2 text-[11px] leading-relaxed text-muted">
      <p><strong className="text-fg">O que significa:</strong> {def.description}</p>
      <p><strong className="text-fg">Fórmula:</strong> {def.formula}</p>
      <p className="break-words"><strong className="text-fg">Neste período:</strong> {metric.calculation}</p>
      <p><strong className="text-fg">Referência:</strong> {metric.reference}</p>
      <p><strong className="text-fg">Fonte:</strong> {def.source}{metric.sourceNote?"; "+metric.sourceNote:""}</p>
      <p><strong className="text-fg">Amostra:</strong> {metric.sample}</p>
      <p><strong className="text-fg">Investigação sugerida:</strong> {def.action}</p>
    </div>
  </details>;
}

export function DiagnosticoIntelligence({analysis, decision, campaignName, offerName, scope, onConfigure}:{
  analysis:CampaignIntelligence|null|undefined;decision?:DecisionResult|null;campaignName:string|null;offerName:string;scope:string;onConfigure:()=>void;
}){
  const [showAll,setShowAll]=useState(false);
  const [showWarnings,setShowWarnings]=useState(false);
  const decisionTitle = decision?.analyzedObjectName || campaignName || offerName;
  const decisionLevelLabel =
    decision?.level === "adset"
      ? "Conjunto"
      : decision?.level === "campaign"
        ? "Campanha"
        : undefined;
  if(!analysis) return <div className="space-y-3">
    {decision && <DiagnosticoDecisionCard decision={decision} campaignName={decisionTitle} offerName={offerName} levelLabel={decisionLevelLabel}/>}
    <Card className="p-3">
      <div className="flex items-start gap-2"><Activity className="mt-0.5 size-4 shrink-0 text-primary"/><div>
        <h2 className="text-sm font-semibold text-fg">Inteligência de campanhas</h2>
        <p className="mt-1 text-xs text-muted">{campaignName ? "Para analisar esta oferta, use a fonte de vendas vinculadas (UTM exata) e confirme a configuração financeira." : "Selecione uma campanha individual e a fonte de vendas vinculadas (UTM exata) para analisar sua oferta sem misturar os resultados de outros produtos."}</p>
      </div></div>
    </Card>
  </div>;
  const counts=analysis.metrics.reduce((a,m)=>({...a,[m.status]:(a[m.status]??0)+1}),{} as Partial<Record<MetricStatus,number>>);
  return <div className="space-y-3">
    {decision && <DiagnosticoDecisionCard decision={decision} campaignName={decisionTitle} offerName={offerName} levelLabel={decisionLevelLabel}/>}
    <Card className="space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5"><Activity className="size-4 shrink-0 text-primary"/><h2 className="text-sm font-semibold text-fg">Inteligência de campanhas</h2></div>
          <p className="mt-0.5 break-words text-xs font-medium text-fg">{campaignName??offerName}</p>
          <p className="mt-1 break-words text-[11px] text-muted">{scope}</p>
          <p className="mt-1 text-[11px] text-muted">Ticket de referência: <strong className="text-fg">{formatIntelligenceValue(analysis.ticket,"brl")}</strong> {analysis.ticketSource==="observed"?"· observado":analysis.ticketSource==="manual"?"· manual":""} {!analysis.configured?"· oferta ainda não salva":""}</p>
        </div>
        <Button size="sm" variant="secondary" onClick={onConfigure}><SlidersHorizontal className="size-3.5"/> Configurar oferta</Button>
      </div>
      <div className="flex flex-wrap gap-1.5" aria-label="Resumo das classificações">
        {(["healthy","attention","critical","insufficient","missing","undefined"] as MetricStatus[]).filter(s=>(counts[s]??0)>0).map(s=><Badge key={s} tone={TONES[s]}>{counts[s]} · {STATUS_LABELS[s]}</Badge>)}
      </div>
    <div className="rounded-xl border border-line bg-surface/70 p-3">
      <h3 className="text-xs font-semibold text-fg">O que fazer agora</h3>
      {analysis.recommendations.map((r,i)=><div key={r.stage} className="mt-2 border-t border-line pt-2 text-xs leading-relaxed">
        <p className="font-semibold text-fg">{i+1}. {r.title}</p>
        <p className="mt-1 break-words text-muted">{r.evidence}</p>
        <p className="mt-1 text-fg">{r.action}</p>
        <p className="mt-1 text-[11px] text-muted"><strong>Reavaliar:</strong> {r.reassess}</p>
      </div>)}
      <p className="mt-2 text-[11px] text-muted">Orientação consultiva. Nenhuma alteração de orçamento ou status é executada.</p>
    </div>
    {analysis.warnings.length>0&&<div className="rounded-lg border border-chart-amber/25 bg-chart-amber/5 p-2">
      <button type="button" aria-expanded={showWarnings} onClick={()=>setShowWarnings(v=>!v)} className="flex w-full items-center justify-between gap-2 text-left text-xs font-semibold text-chart-amber">Limitações dos dados ({analysis.warnings.length}) {showWarnings?<ChevronUp className="size-3.5"/>:<ChevronDown className="size-3.5"/>}</button>
      {showWarnings&&<ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-muted">{analysis.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-xs font-semibold text-fg">Métricas e explicações</h3>
      <Button variant="ghost" size="sm" onClick={()=>setShowAll(v=>!v)}>{showAll?"Mostrar essenciais":"Ver todas ("+analysis.metrics.length+")"} {showAll?<ChevronUp className="size-3.5"/>:<ChevronDown className="size-3.5"/>}</Button>
    </div>
    {STAGES.map(stage=>{
      const metrics=analysis.metrics.filter(m=>METRIC_CATALOG[m.id].stage===stage&&(showAll||METRIC_CATALOG[m.id].main));
      return metrics.length>0&&<section key={stage} className="space-y-2">
        <h4 className="text-xs font-semibold text-muted">{STAGE_NAMES[stage]}</h4>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-3 2xl:grid-cols-4">{metrics.map(m=><MetricCard key={m.id} metric={m}/>)}</div>
      </section>;
    })}
  </Card>
  </div>;
}

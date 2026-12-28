"use client";

import { useState, useMemo } from "react";
import { DiagnosticoIntelligence } from "./diagnostico-intelligence";
import { DiagnosticoOfferBaseline } from "./diagnostico-offer-baseline";
import { demoOffer, demoIntelligence, type DemoScenario } from "@/lib/homologacao/intelligence-demo";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { validLowTicket } from "@/lib/diagnostico/low-ticket";

export function DiagnosticoIntelligenceDemo(){
  const [scenario,setScenario]=useState<DemoScenario>("bottleneck");
  const [profile,setProfile]=useState(demoOffer);
  const [edit,setEdit]=useState(false);
  const {analysis,observed}=useMemo(()=>demoIntelligence(profile,scenario),[profile,scenario]);
  return <div className="space-y-3">
    <Card className="space-y-2 p-3">
      <h1 className="text-lg font-semibold text-fg">Homologação da Inteligência</h1>
      <p className="text-sm text-chart-amber">Dados inteiramente fictícios. Nenhum dado é salvo, nenhuma conta Meta é consultada e nenhuma campanha é alterada.</p>
      <label className="label">Cenário de simulação
        <select className="select mt-1 w-full sm:max-w-xs" value={scenario} onChange={e=>setScenario(e.target.value as DemoScenario)}>
          <option value="bottleneck">Gargalos na página e CPA alto</option>
          <option value="healthy">Tráfego e CPA dentro da meta</option>
          <option value="small">Amostra insuficiente / sem vendas</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={()=>setEdit(v=>!v)}>{edit?"Ocultar configuração":"Editar referências de teste"}</Button>
        <Button variant="ghost" size="sm" onClick={()=>setProfile(demoOffer())}>Reiniciar simulação</Button>
      </div>
    </Card>
    {edit&&<Card className="space-y-3 p-3">
      <DiagnosticoOfferBaseline profile={profile} onChange={setProfile} observed={observed}/>
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="label">Receita líquida (R$)<input type="number" min="0" step="0.01" className="input mt-1" disabled={profile.benchmarks.lowTicket?.receiptMode!=="net"} value={profile.netRevenuePerOrder??""} onChange={e=>setProfile({...profile,netRevenuePerOrder:e.target.value===""?null:Number(e.target.value)})}/></label>
        <label className="label">Custos extras (R$)<input type="number" min="0" step="0.01" className="input mt-1" value={profile.additionalVariableCost} onChange={e=>setProfile({...profile,additionalVariableCost:Math.max(0,Number(e.target.value))})}/></label>
        <label className="label">Margem desejada (%)<input type="number" min="0" max="99" className="input mt-1" value={profile.targetMarginPct} onChange={e=>setProfile({...profile,targetMarginPct:Math.min(99,Math.max(0,Number(e.target.value)))})}/></label>
      </div>
      <p className="text-xs text-muted">As alterações são recalculadas nesta tela, apenas em memória. Não existe botão de salvar nem chamadas externas.</p>
      {!validLowTicket(profile.benchmarks.lowTicket)&&<p className="text-xs text-negative" role="alert">Corrija os limites para visualizar a classificação.</p>}
    </Card>}
    <DiagnosticoIntelligence analysis={analysis} campaignName="Campanha fictícia" offerName={profile.productName} scope="Simulação · campanha inteira · dados fictícios" onConfigure={()=>setEdit(true)}/>
  </div>;
}

"use client";

import { useState } from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, Loader2, ScanSearch } from "lucide-react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { PixelConfigItem } from "./pixel-panel";
import type { DiagnosticResult } from "@/lib/tracking/page-diagnostic";

export function PageDiagnosticPanel({ dashboardId, pixels }: { dashboardId:string|null; pixels:PixelConfigItem[] }) {
  const available=pixels.filter(p=>p.platform==="meta");
  const [url,setUrl]=useState("");
  const [selected,setSelected]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [history,setHistory]=useState<DiagnosticResult[]>([]);
  const [active,setActive]=useState(0);
  const pixel=available.find(p=>p.id===selected)??available[0];
  const result=history[active];
  const approved=result?.findings.filter(f=>f.status==="pass").length??0;
  const attention=result?.findings.filter(f=>f.status==="warning").length??0;
  async function run(){
    if(!dashboardId||!pixel||!url.trim()||busy)return;
    setBusy(true);setError("");
    try{
      const response=await fetch("/api/tests/page-diagnostic",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dashboardId,pixelId:pixel.id,url:url.trim()}),signal:AbortSignal.timeout(27000)});
      const data=await response.json() as {ok?:boolean;result?:DiagnosticResult;error?:string};
      if(!response.ok||!data.ok||!data.result){setError(data.error??"Não foi possível verificar a página.");return;}
      const fresh=data.result;
      setHistory(prev=>[fresh,...prev].slice(0,5));setActive(0);
    }catch{setError("A consulta não foi concluída. Tente novamente.");}
    finally{setBusy(false);}
  }
  return <Card className="lg:col-span-2">
    <CardHeader title={<span className="flex items-center gap-2"><ScanSearch className="size-4 text-primary"/><span>Diagnóstico de página</span></span>}
      description="Verifique o HTML público, a instalação dos scripts e a propagação das UTMs antes de anunciar."
      action={<Badge tone="neutral">Sem disparo de eventos</Badge>}/>
    <div className="space-y-4 p-5">
      <form className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] md:items-end" onSubmit={e=>{e.preventDefault();void run();}}>
        <div><label className="label" htmlFor="diag-url">URL da página</label>
          <input className="input w-full" id="diag-url" type="url" required value={url} placeholder="https://sua-pagina.com.br/" onChange={e=>setUrl(e.target.value)}/></div>
        <div><label className="label" htmlFor="diag-pixel">Pixel Meta</label>
          <select className="input w-full" id="diag-pixel" value={pixel?.id??""} onChange={e=>setSelected(e.target.value)}>
            {!available.length&&<option value="">Nenhum Pixel neste dashboard</option>}
            {available.map(p=><option key={p.id} value={p.id}>{p.name||p.pixel_id}{p.status!=="active"?" (inativo)":""}</option>)}
          </select></div>
        <Button type="submit" disabled={busy||!dashboardId||!pixel||!url.trim()}>
          {busy?<Loader2 className="animate-spin"/>:<ScanSearch/>}{busy?"Verificando…":"Testar página"}</Button>
      </form>
      <p className="text-xs text-muted">Diagnóstico não invasivo: apenas leitura do HTML inicial e simulação do script RRBFY. Não abre checkout, não executa scripts externos e não envia eventos. Botões e tags dinâmicos podem ficar inconclusivos.</p>
      {!available.length&&<p className="text-xs text-muted">Configure um Pixel Meta neste dashboard para liberar a análise.</p>}
      {error&&<p role="alert" className="rounded-lg border border-negative/25 bg-negative/10 p-3 text-xs text-negative">{error}</p>}
      {result&&<section aria-live="polite" className="space-y-3">
        <div className="flex flex-wrap justify-between gap-2 rounded-lg border border-line bg-elevated p-3">
          <div className="min-w-0"><p className="break-all text-sm font-medium text-fg">{result.page}</p>
            <p className="mt-1 text-xs text-muted">{new Date(result.checkedAt).toLocaleString("pt-BR")} · HTML + simulação</p></div>
          <div className="flex flex-wrap items-center gap-2"><Badge tone="positive">{approved} verificados</Badge>
            <Badge tone="warning">{attention} alertas</Badge><Badge>{result.findings.length-approved-attention} inconclusivos</Badge></div>
        </div>
        <div className="divide-y divide-line rounded-lg border border-line">
          {result.findings.map(f=><div key={f.id} className="flex items-start gap-3 p-3">
            {f.status==="pass"?<CheckCircle2 className="mt-0.5 size-4 shrink-0 text-positive"/>:f.status==="warning"?<AlertTriangle className="mt-0.5 size-4 shrink-0 text-chart-amber"/>:<CircleHelp className="mt-0.5 size-4 shrink-0 text-muted"/>}
            <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-sm font-medium text-fg">{f.title}</span><Badge tone={f.status==="pass"?"positive":f.status==="warning"?"warning":"neutral"}>{f.status==="pass"?"Verificado":f.status==="warning"?"Revisar":"Inconclusivo"}</Badge></div>
              <p className="mt-1 text-xs text-muted">{f.detail}</p>
              {f.examples?.map((s,i)=><p key={i} className="mt-1 break-all font-mono text-[11px] text-muted">{s}</p>)}
            </div>
          </div>)}
        </div>
      </section>}
      {history.length>0&&<div className="space-y-2"><h3 className="text-xs font-semibold text-fg">Diagnósticos nesta sessão</h3>
        <div className="flex flex-wrap gap-2">{history.map((h,i)=><button key={i} aria-pressed={active===i} type="button" className={`rounded-lg border px-3 py-2 text-left text-xs ${active===i?"border-primary text-fg":"border-line text-muted"}`} onClick={()=>setActive(i)}>{new Date(h.checkedAt).toLocaleTimeString("pt-BR")} · {h.page}</button>)}</div></div>}
    </div>
  </Card>;
}

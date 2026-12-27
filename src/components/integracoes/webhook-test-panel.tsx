"use client";

import { useEffect, useState } from "react";
import { Card, CardHeader, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";

type Webhook = { id: string; name: string; platform: string; status: string };
type Receipt = { id: string; event_type: string; created_at: string };

function Receipts({dashboardId, webhook}: {dashboardId:string;webhook:Webhook}) {
  const [receipts,setReceipts] = useState<Receipt[]>([]);
  const [error,setError] = useState("");
  const [checking,setChecking] = useState(true);
  const [refresh,setRefresh] = useState(0);
  const [startedAt,setStartedAt] = useState<number|null>(null);
  const [expired,setExpired] = useState(false);
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    async function check() {
      try {
        const res = await fetch(`/api/integrations/webhook-test?dashboardId=${encodeURIComponent(dashboardId)}&webhookId=${encodeURIComponent(webhook.id)}`,{cache:"no-store",signal:controller.signal});
        const data = await res.json() as {ok?:boolean;receipts?:Receipt[];error?:string};
        if(disposed) return;
        if(!res.ok || !data.ok) { setError(data.error??"Consulta indisponível."); return; }
        setError(""); setReceipts(data.receipts??[]);
      } catch {
        if(!disposed) setError("Falha de comunicação ao consultar os recibos.");
      } finally {
        if(!disposed) {
          setChecking(false);
          if(startedAt && Date.now()-startedAt < 180000) timer=setTimeout(check,5000);
          else if(startedAt) setExpired(true);
        }
      }
    }
    void check();
    return () => {disposed=true;controller.abort();clearTimeout(timer);};
  },[dashboardId,webhook.id,refresh,startedAt]);

  const matched = startedAt ? receipts.filter(r=>Date.parse(r.created_at)>=startedAt) : receipts;
  const latest = matched[0];
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" disabled={webhook.status!=="active"} onClick={()=>{setStartedAt(Date.now());setExpired(false);setChecking(true);}}>Aguardar novo teste da Hotmart</Button>
      <Button type="button" variant="secondary" onClick={()=>{setChecking(true);setRefresh(n=>n+1);}}><RefreshCw/>Atualizar</Button>
      <Badge tone={webhook.status!=="active"?"warning":error?"negative":latest?"positive":"neutral"}>{webhook.status!=="active"?"Webhook inativo":error?"Consulta indisponível":latest?"Teste recebido — OK":checking?"Consultando…":expired?"Nenhum novo teste recebido":"Aguardando teste"}</Badge>
    </div>
    <p className="text-xs text-muted">Na Hotmart, envie o teste de configuração deste webhook. O RRBFY confirma apenas testes autenticados e registrados; não cria pedidos nem envia Purchase à Meta. A consulta automática dura 3 minutos.</p>
    {error&&<p role="alert" className="text-xs text-negative">{error}</p>}
    {latest&&<div className="space-y-2 rounded-lg border border-line p-3 text-xs">
      <p className="font-medium text-positive">Recebido em {new Date(latest.created_at).toLocaleString("pt-BR")}</p>
      {matched.slice(0,10).map(r=><p key={r.id} className="text-muted">{r.event_type} · {new Date(r.created_at).toLocaleTimeString("pt-BR")} · Ignorado nas vendas</p>)}
    </div>}
    {!latest&&!error&&<p className="text-xs text-muted">Nenhum recibo deste {startedAt?"novo teste":"webhook"}. Testes anteriores a esta atualização não possuem identificação individual; envie um novo. Se não chegar, consulte a resposta HTTP no histórico da Hotmart e confira URL e Hottok.</p>}
  </div>;
}

export function WebhookTestPanel({dashboardId, webhooks, initialWebhookId}:{dashboardId:string|null;webhooks:Webhook[];initialWebhookId?:string}) {
  const available=webhooks.filter(w=>w.platform==="hotmart");
  const [selected,setSelected]=useState(initialWebhookId??"");
  const webhook=available.find(w=>w.id===selected)??available[0];
  return <Card>
    <CardHeader title="1. Testar conexão Hotmart" description="Confirme o recebimento do teste de configuração enviado pela Hotmart."/>
    <div className="space-y-3 p-5">
      {dashboardId&&webhook?<><label className="label" htmlFor="webhook-test-select">Webhook deste dashboard</label>
        <select className="input" id="webhook-test-select" value={webhook.id} onChange={e=>setSelected(e.target.value)}>{available.map(w=><option key={w.id} value={w.id}>{w.name} {w.status!=="active"?"(inativo)":""}</option>)}</select>
        <Receipts key={webhook.id} dashboardId={dashboardId} webhook={webhook}/>
      </>:<p className="text-xs text-muted">Cadastre um webhook Hotmart no assistente para testar a conexão.</p>}
    </div>
  </Card>;
}

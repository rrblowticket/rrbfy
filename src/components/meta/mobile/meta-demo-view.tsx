"use client";

import Link from "next/link";
import { useState } from "react";
import { FlaskConical, RotateCcw, ArrowLeft } from "lucide-react";
import type { MetaLevel, MetaRowStatus } from "@/lib/data/meta";
import { DEFAULT_VISIBLE_COLUMNS_BY_LEVEL, type MetaColumnId } from "../meta-columns-config";
import { createMobileDemoSession, DEMO_DASHBOARD_ID } from "@/lib/homologacao/mobile-demo";
import { MetaMobileView } from "./meta-mobile-view";

export function MetaDemoView() {
  const [resetKey, setResetKey] = useState(0);
  return <DemoSession key={resetKey} onReset={() => setResetKey((n) => n+1)} />;
}

function DemoSession({onReset}:{onReset:()=>void}) {
  const [session] = useState(createMobileDemoSession);
  const [allRows, setAllRows] = useState(() => session.rows());
  const [tab,setTab]=useState<MetaLevel>("campaigns");
  const [status,setStatus]=useState<"all"|MetaRowStatus>("all");
  const [search,setSearch]=useState("");
  const [creatives,setCreatives]=useState(false);
  const [columns,setColumns]=useState<Record<MetaLevel,MetaColumnId[]>>(() => ({
    ...DEFAULT_VISIBLE_COLUMNS_BY_LEVEL,
    campaigns:["sales","cpa","spend","revenue","profit","roas","margin","roi","ic","cpi","ctr","cpc","impressions","linkClicks"],
    adsets:["sales","cpa","spend","revenue","profit","roas","ic","ctr","cpc","impressions"],
    ads:["sales","cpa","spend","revenue","profit","roas","ctr","cpc","impressions"],
  }));
  const [notice,setNotice]=useState<{tone:"ok";text:string}|null>(null);
  const [auditCount,setAuditCount]=useState(0);
  const refresh=()=>{
    setAllRows(session.rows());
    setAuditCount(session.auditCount());
  };
  const rows=allRows[tab].filter(row=>(status==="all"||row.status===status)&&row.name.toLowerCase().includes(search.toLowerCase().trim()));
  return (
    <div className="mx-auto max-w-md space-y-3">
      <div className="rounded-xl border border-chart-amber/40 bg-chart-amber/10 p-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-chart-amber">
          <FlaskConical className="size-4 shrink-0" /> HOMOLOGAÇÃO · SIMULAÇÃO LOCAL
        </div>
        <h1 className="mt-1.5 text-sm font-semibold text-fg">Meta Ads — modo de demonstração</h1>
        <p className="mt-1 text-xs leading-relaxed text-muted">Campanhas e valores fictícios. Orçamentos, pausas, métricas e criativos podem ser testados sem enviar dados à Meta ou gravar no banco.</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" onClick={onReset} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-fg"><RotateCcw className="size-3.5"/> Reiniciar teste</button>
          <Link href="/meta" className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-muted"><ArrowLeft className="size-3.5"/> Voltar ao Meta</Link>
        </div>
        {auditCount>0 && <p role="status" className="mt-2 text-[11px] text-positive-bright">{auditCount} operação(ões) registrada(s) apenas nesta simulação.</p>}
      </div>
      <MetaMobileView
        simulated managementRequest={session.request} dashboardId={DEMO_DASHBOARD_ID}
        tab={tab} rows={rows} allRowsByLevel={allRows}
        visibleColumns={columns[tab]} search={search} statusFilter={status}
        showCreatives={creatives} prefsNotice={notice}
        onToggleShowCreatives={setCreatives}
        onTabChange={(next)=>{setTab(next);setSearch("");setStatus("all");setNotice(null);}}
        onSearchChange={setSearch} onStatusFilterChange={setStatus}
        onSaveColumns={(next)=>{setColumns((prev)=>({...prev,[tab]:next}));setNotice({tone:"ok",text:"Métricas atualizadas nesta simulação (sem salvar no banco)."});}}
        onRefresh={refresh}
        onStatusConfirmed={refresh}
      />
    </div>
  );
}

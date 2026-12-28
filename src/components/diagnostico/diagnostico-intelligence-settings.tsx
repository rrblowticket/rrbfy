"use client";

import { BAND_KEYS, BAND_SPECS, SAMPLE_KEYS, SAMPLE_LABELS, defaultIntelligenceSettings, validIntelligenceSettings, type IntelligenceSettings } from "@/lib/diagnostico/intelligence-config";
import type { LowTicketSettings } from "@/lib/diagnostico/low-ticket";

export function DiagnosticoIntelligenceSettings({ settings, onChange }: { settings: LowTicketSettings; onChange:(v:IntelligenceSettings)=>void }) {
  const config=settings.intelligence??defaultIntelligenceSettings(settings.rates.cpv);
  const valid=validIntelligenceSettings(config,settings.rates.cpv,settings.rates.cpi);
  return <details className="rounded-xl border border-line bg-elevated/25 p-3">
    <summary className="cursor-pointer font-semibold text-fg">Faixas de classificação e amostra mínima</summary>
    <p className="mt-2 text-muted">Ajuste por oferta. Referências são parâmetros de orientação, não regras universais. Os limites exatos são mostrados na análise.</p>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <h4 className="font-semibold">Faixas saudáveis e críticas</h4>
      <button type="button" className="text-primary" onClick={()=>onChange(defaultIntelligenceSettings(settings.rates.cpv))}>Restaurar faixas e mínimos</button>
    </div>
    <div className="mt-2 space-y-2">
      {BAND_KEYS.map(key=>{
        const spec=BAND_SPECS[key],b=config.bands[key];
        return <div key={key} className="grid min-w-0 grid-cols-2 gap-2 rounded-lg border border-line p-2 sm:grid-cols-[minmax(0,1fr)_112px_112px] sm:items-end">
          <span className="col-span-2 font-medium text-fg sm:col-span-1">{spec.label}</span>
          <label className="min-w-0 label">{spec.direction==="lower"?"Saudável abaixo":"Saudável acima"}
            <input type="number" min="0.01" max={spec.max} step="0.01" className="input mt-1 w-full min-w-0" value={b.healthy} onChange={e=>onChange({...config,bands:{...config.bands,[key]:{...b,healthy:Number(e.target.value)}}})}/>
          </label>
          <label className="min-w-0 label">{spec.direction==="lower"?"Crítico acima":"Crítico abaixo"}
            <input type="number" min="0" max={spec.max} step="0.01" className="input mt-1 w-full min-w-0" placeholder="Sem faixa" value={b.critical??""} required={spec.critical!==null} onChange={e=>onChange({...config,bands:{...config.bands,[key]:{...b,critical:e.target.value===""?null:Number(e.target.value)}}})}/>
          </label>
        </div>;
      })}
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="label">CPV crítico acima de (% do ticket)
          <input type="number" min={settings.rates.cpv} max="100" step="0.1" className="input mt-1" value={config.cpvCriticalPct} onChange={e=>onChange({...config,cpvCriticalPct:Number(e.target.value)})}/>
        </label>
        <label className="label">CPI crítico acima de (% do ticket, opcional)
          <input type="number" min={settings.rates.cpi} max="100" step="0.1" className="input mt-1" placeholder="Acima da meta: atenção" value={config.cpiCriticalPct??""} onChange={e=>onChange({...config,cpiCriticalPct:e.target.value===""?null:Number(e.target.value)})}/>
        </label>
      </div>
      <div className="rounded-lg border border-line p-2">
        <p className="font-medium">ROAS líquido (x)</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {[["healthy","Saudável acima"],["attentionMin","Atenção a partir de"],["criticalBelow","Crítico abaixo"]] .map(([k,label]) => {
            const key=k as keyof IntelligenceSettings["roas"];
            return <label key={key} className="label">{label}<input type="number" min={key==="healthy"?"0.01":"0"} step="0.01" className="input mt-1" value={config.roas[key]} onChange={e=>onChange({...config,roas:{...config.roas,[key]:Number(e.target.value)}})}/></label>
          })}
        </div>
        <p className="mt-1 text-muted">Entre o limite crítico e o início da atenção: faixa não definida. Igualando ambos elimina a lacuna. O equilíbrio financeiro tem prioridade.</p>
      </div>
    </div>
    <h4 className="mb-2 mt-4 font-semibold">Volume mínimo de dados</h4>
    <div className="grid gap-2 sm:grid-cols-2">
      {SAMPLE_KEYS.map(key=><label key={key} className="label">{SAMPLE_LABELS[key]}<input type="number" min="1" max={key==="days"?366:10000000} step="1" className="input mt-1" value={config.minimums[key]} onChange={e=>onChange({...config,minimums:{...config.minimums,[key]:Number(e.target.value)}})}/></label>)}
    </div>
    <p className="mt-2 text-muted">Quando o volume não basta, a métrica aparece como amostra pequena, sem diagnóstico conclusivo. Custos de visita/checkout exigem volume de LPV/IC; resultados financeiros exigem compras e dias de entrega.</p>
    {!valid&&<p role="alert" className="mt-2 text-negative">Revise os limites: valores devem estar na faixa e na ordem correta. A configuração não será salva enquanto estiver inválida.</p>}
  </details>;
}

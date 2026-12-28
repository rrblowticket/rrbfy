"use client";

import { DEFAULT_LOW_TICKET, LOW_TICKET_DEFAULTS, lowTicketInputs, type LowTicketSettings, type LowTicketRates } from "@/lib/diagnostico/low-ticket";
import type { ProductFinancialProfileInput } from "@/lib/diagnostico/types";
import { DiagnosticoIntelligenceSettings } from "./diagnostico-intelligence-settings";
import { DiagnosticoDecisionSettings } from "./diagnostico-decision-settings";
import { defaultDecisionSettings } from "@/lib/diagnostico/decision/decision-config";
import { formatCurrency } from "@/lib/utils";

const labels: Record<keyof LowTicketRates, string> = {
  cpv: "CPV máx. — custo por visita", cpi: "CPI máx. — custo por checkout iniciado",
  cpaIdeal: "CPA ideal — custo por compra", cpaAcceptable: "CPA aceitável",
  cpaAttention: "CPA em atenção", adsetBudget: "Orçamento de referência/conjunto",
};

export function DiagnosticoOfferBaseline({ profile, onChange, observed }: {
  profile: ProductFinancialProfileInput;
  onChange: (p: ProductFinancialProfileInput) => void;
  observed: { count: number; gross: number | null; net: number | null };
}) {
  const settings = profile.benchmarks.lowTicket ?? DEFAULT_LOW_TICKET;
  const set = (patch: Partial<LowTicketSettings>) => onChange({ ...profile, benchmarks: { ...profile.benchmarks, lowTicket: { ...settings, ...patch } } });
  const derived = lowTicketInputs(profile, observed.count, observed.gross, observed.net);
  const money = (v: number | null | undefined) => v == null ? "—" : formatCurrency(v);
  return (
    <section className="space-y-3 rounded-xl border border-line bg-elevated/25 p-3">
      <div>
        <h3 className="text-sm font-semibold text-fg">Configuração financeira da oferta</h3>
        <p className="mt-1 text-muted">Referências em BRL, exclusivas desta campanha. Nenhuma alteração automática na Meta.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="label">Nome da oferta<input className="input mt-1" required maxLength={120} value={profile.productName} onChange={e => onChange({ ...profile, productName:e.target.value })}/></label>
        <label className="label">Plataforma de vendas<select className="select mt-1" value={settings.platform} onChange={e => set({ platform:e.target.value })}>{["Hotmart","Kiwify","Cakto","Eduzz","Monetizze","Outra"].map(p => <option key={p}>{p}</option>)}</select></label>
        <label className="label">Preço principal (R$)<input className="input mt-1" type="number" min="0.01" step="0.01" value={settings.price ?? ""} onChange={e => set({price:e.target.value ? Number(e.target.value) : null})}/></label>
        <label className="label">Ticket médio estimado (R$)<input className="input mt-1" type="number" min="0.01" step="0.01" value={settings.estimatedTicket ?? ""} onChange={e => set({estimatedTicket:e.target.value ? Number(e.target.value) : null})}/></label>
        <label className="label">Fonte do ticket<select className="select mt-1" value={settings.source} onChange={e => set({source:e.target.value as LowTicketSettings["source"]})}><option value="manual">Estimativa manual</option><option value="observed">Vendas aprovadas atribuídas</option></select></label>
        <label className="label">Mínimo de compras para dados reais<input className="input mt-1" type="number" min="1" max="100000" step="1" value={settings.minOrders} onChange={e => set({minOrders:Number(e.target.value)})}/></label>
        <label className="label">Recebimento antes dos anúncios<select className="select mt-1" value={settings.receiptMode} onChange={e => set({receiptMode:e.target.value as LowTicketSettings["receiptMode"],receiptPercent:e.target.value==="fees"?10:100})}><option value="net">Valor já líquido (não descontar taxas)</option><option value="commission">Recebo percentual líquido/comissão</option><option value="fees">Descontar percentual de taxas do bruto</option></select></label>
        {settings.receiptMode !== "net" && <label className="label">{settings.receiptMode === "fees" ? "Taxas da plataforma (%)" : "Percentual líquido recebido (%)"}<input className="input mt-1" type="number" min="0" max="100" step="0.01" value={settings.receiptPercent} onChange={e => set({receiptPercent:Number(e.target.value)})}/></label>}
      </div>
      <p className="text-muted">{derived?.observed ? `Usando números de ${observed.count} compras aprovadas e atribuídas no período.` : settings.source==="observed" ? `Amostra insuficiente ou indisponível (${observed.count}/${settings.minOrders}); usando estimativa manual.` : "Usando estimativa manual."} Ticket: <strong>{money(derived?.ticket)}</strong> • Receita antes dos custos extras: <strong>{money(derived?.receipt)}</strong>.</p>
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold">Linha de base Low Ticket</h4><button type="button" className="text-primary" onClick={() => set({rates:{...LOW_TICKET_DEFAULTS}})}>Restaurar padrões</button></div>
      <div className="grid gap-2 sm:grid-cols-2">
        {(Object.keys(labels) as (keyof LowTicketRates)[]).map(key => <label key={key} className="min-w-0 rounded-lg border border-line p-2.5">
          <span className="block text-muted">{labels[key]}</span><span className="mt-1 flex items-center gap-2"><input aria-label={labels[key]+" (%)"} type="number" min="0" max="100" step="0.1" className="input w-24 min-w-0" value={settings.rates[key]} onChange={e=>set({rates:{...settings.rates,[key]:Number(e.target.value)}})}/>% <strong className="ml-auto whitespace-nowrap text-fg">{money(derived?.amounts[key])}</strong></span>
        </label>)}
      </div>
      <DiagnosticoIntelligenceSettings settings={settings} onChange={intelligence=>set({intelligence})}/>
      <DiagnosticoDecisionSettings value={settings.decision??defaultDecisionSettings()} onChange={decision=>set({decision})}/>
      <p className="text-muted">Percentuais são referências editáveis de teste, não garantias de desempenho. A meta efetiva de CPA respeita a viabilidade financeira e a margem desejada.</p>
    </section>
  );
}

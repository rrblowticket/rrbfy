import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_LOW_TICKET, LOW_TICKET_DEFAULTS, lowTicketInputs, validLowTicket, selectCampaignProfile } from "../src/lib/diagnostico/low-ticket";
import { computeProductEconomics, DEFAULT_FINANCIAL_PROFILE } from "../src/lib/diagnostico/profiles";
import type { ProductFinancialProfileInput } from "../src/lib/diagnostico/types";

function offer(patch: Partial<typeof DEFAULT_LOW_TICKET> = {}, profile: Partial<ProductFinancialProfileInput> = {}): ProductFinancialProfileInput {
  return { ...DEFAULT_FINANCIAL_PROFILE, ...profile, productKey:"campaign:123", benchmarks: { ...DEFAULT_FINANCIAL_PROFILE.benchmarks, lowTicket: { ...DEFAULT_LOW_TICKET, price:27.90, receiptMode:"commission", receiptPercent:80, ...patch } } };
}
test("ticket low ticket: seis referências editáveis", () => {
  const r = lowTicketInputs(offer(), 0, null, null)!;
  assert.equal(r.ticket,27.90);
  assert.equal(r.amounts.cpv?.toFixed(2),"1.40");
  assert.equal(r.amounts.cpi?.toFixed(2),"6.98");
  assert.equal(r.amounts.cpaIdeal?.toFixed(2),"9.77");
  assert.equal(r.amounts.adsetBudget?.toFixed(2),"12.56");
});
test("recebimento líquido não desconta comissão/taxas outra vez", () => {
  assert.equal(lowTicketInputs(offer({ receiptMode:"net", receiptPercent:30 }, { netRevenuePerOrder:22 }), 0, null, null)?.receipt,22);
  assert.equal(lowTicketInputs(offer({ receiptMode:"fees", receiptPercent:20, price:100 }), 0, null, null)?.receipt,80);
});
test("dados reais exigem compras suficientes e ambos valores disponíveis", () => {
  const p=offer({ source:"observed", minOrders:10 });
  assert.equal(lowTicketInputs(p,9,50,35)?.observed,false);
  assert.equal(lowTicketInputs(p,10,50,null)?.observed,false);
  assert.equal(lowTicketInputs(p,10,50,35)?.ticket,50);
  assert.equal(lowTicketInputs(p,10,50,35)?.receipt,35);
});
test("CPA respeita limite da margem e não inventa meta sem líquido", () => {
  const p=offer({ price:100, receiptPercent:40 }, { targetMarginPct:20, additionalVariableCost:20, cpaTarget:90 });
  assert.equal(computeProductEconomics(p,0,0,0,null,null).cpaTarget,12);
  const unknown=offer({ receiptMode:"net" });
  assert.equal(computeProductEconomics(unknown,0,0,0,null,null).cpaTarget,null);
});
test("não existe CPA viável com custo maior que receita", () => {
  const p=offer({ receiptPercent:10 }, { additionalVariableCost:5,cpaTarget:9 });
  const r=computeProductEconomics(p,0,0,0,null,null);
  assert.equal(r.isUnviable,true); assert.equal(r.cpaTarget,null);
});
test("configuração rejeita porcentagem ou ordem inválida", () => {
  assert.equal(validLowTicket(DEFAULT_LOW_TICKET),true);
  assert.equal(validLowTicket({ ...DEFAULT_LOW_TICKET, rates:{...LOW_TICKET_DEFAULTS, cpv:101} }),false);
  assert.equal(validLowTicket({ ...DEFAULT_LOW_TICKET, rates:{...LOW_TICKET_DEFAULTS, cpaIdeal:80} }),false);
  assert.equal(validLowTicket({ ...DEFAULT_LOW_TICKET, price:Infinity }),false);
});
test("perfil de campanha nunca é reutilizado em outra campanha ou visão comercial", () => {
  const p=offer();
  assert.equal(selectCampaignProfile([p],"123",true,DEFAULT_FINANCIAL_PROFILE),p);
  assert.equal(selectCampaignProfile([p],"456",true,DEFAULT_FINANCIAL_PROFILE).productKey,"campaign:456");
  assert.equal(selectCampaignProfile([p],"all",true,DEFAULT_FINANCIAL_PROFILE).productKey,"default");
  assert.equal(selectCampaignProfile([p],"123",false,DEFAULT_FINANCIAL_PROFILE).productKey,"default");
});
test("preço bruto legado não é receita líquida presumida", () => {
  const r=computeProductEconomics({...DEFAULT_FINANCIAL_PROFILE,planPrices:[27.9]},0,0,0,null,null);
  assert.equal(r.netUnitRevenueL,null);
  assert.equal(r.cpaTarget,null);
});

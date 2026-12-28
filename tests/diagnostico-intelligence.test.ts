import test from "node:test";
import assert from "node:assert/strict";
import { defaultIntelligenceSettings, validIntelligenceSettings, classifyBand, classifyRoas } from "@/lib/diagnostico/intelligence-config";
import { evaluateCampaignIntelligence } from "@/lib/diagnostico/intelligence";
import { computeAggregatedMetrics } from "@/lib/diagnostico/engine";
import { DEFAULT_FINANCIAL_PROFILE, computeProductEconomics } from "@/lib/diagnostico/profiles";
import { DEFAULT_LOW_TICKET, validLowTicket } from "@/lib/diagnostico/low-ticket";
import type { DiagnosticRawMetaRow, ConsolidatedCheckout, ProductFinancialProfileInput } from "@/lib/diagnostico/types";

function row(patch:Partial<DiagnosticRawMetaRow>={}):DiagnosticRawMetaRow {
  return {adAccountId:"account",currency:"BRL",date:"2026-12-20",campaignId:"123",campaignName:"Oferta",
    adsetId:"12",adsetName:"Conjunto",adId:"11",adName:"Anúncio",spend:120,impressions:6000,reach:3000,linkClicks:600,
    outboundClicks:550,landingPageViews:510,lpvMeasured:true,addToCart:0,initiateCheckout:120,icMeasured:true,icValueAvailable:true,
    creativeFormat:"video",video3sViews:2000,thruplays:500,videoPlays:2600,videoP100:350,...patch};
}
function checkout(i:number,patch:Partial<ConsolidatedCheckout>={}):ConsolidatedCheckout {
  return {checkoutRootKey:"HP"+i,platform:"hotmart",date:"2026-12-20",createdAt:"2026-12-20T12:00:00Z",status:"approved",
    paymentMethod:"pix",grossTotal:27.9,netTotal:22,itemsCount:1,hasBumpOrUpsell:i%3===0,bumpItemsCount:i%3===0?1:0,
    mainProductName:"Oferta",parsedCampaignName:null,parsedCampaignId:"123",parsedAdsetName:null,parsedAdsetId:"12",parsedAdName:null,parsedAdId:"11",
    hasAnyUtmOrTracking:true,matchedCampaignId:"123",matchedAdsetId:"12",matchedAdId:"11",attributionState:"matched_entity",...patch};
}
function profile(patch:Partial<ProductFinancialProfileInput>={}):ProductFinancialProfileInput {
  return {...DEFAULT_FINANCIAL_PROFILE,productKey:"campaign:123",productName:"Oferta",id:"saved",netRevenuePerOrder:22,additionalVariableCost:1,
    benchmarks:{...DEFAULT_FINANCIAL_PROFILE.benchmarks,lowTicket:{...DEFAULT_LOW_TICKET,price:27.9}},...patch};
}
function analyze(rows:DiagnosticRawMetaRow[],sales:ConsolidatedCheckout[],p=profile(),options:Partial<{commercialConfirmed:boolean;icTrackingConfigured:boolean;historicalGap:boolean;deliveryDays:number;partialDay:boolean}>={}){
  const summary=computeAggregatedMetrics({rows,exactCheckouts:sales,unattributedCheckouts:[]});
  const economics=computeProductEconomics(p,summary.spend,summary.exactNetRevenue,summary.exactCheckoutsApproved,
    summary.exactCheckoutsApproved?summary.exactGrossRevenue/summary.exactCheckoutsApproved:null,
    summary.exactCheckoutsApproved?summary.exactNetRevenue/summary.exactCheckoutsApproved:null);
  const analysis=evaluateCampaignIntelligence({summary,rows,checkouts:sales,profile:p,economics,commercialConfirmed:true,
    icTrackingConfigured:true,historicalGap:false,deliveryDays:3,partialDay:false,...options});
  assert.ok(analysis);return analysis;
}
const sales=Array.from({length:15},(_,i)=>checkout(i));
const metric=(a:ReturnType<typeof analyze>,id:string)=>{const m=a.metrics.find(m=>m.id===id);assert.ok(m);return m;};
test("limites exatos CPM, CPV e Connect Rate",()=>{
  const s=defaultIntelligenceSettings();
  assert.equal(classifyBand(24.99,s.bands.cpm,"lower"),"healthy");
  assert.equal(classifyBand(25,s.bands.cpm,"lower"),"attention");
  assert.equal(classifyBand(50,s.bands.cpm,"lower"),"attention");
  assert.equal(classifyBand(50.01,s.bands.cpm,"lower"),"critical");
  assert.equal(classifyBand(90,s.bands.connect,"higher"),"attention");
  assert.equal(classifyBand(80,s.bands.connect,"higher"),"attention");
  assert.equal(classifyBand(79.99,s.bands.connect,"higher"),"critical");
});
test("ROAS respeita faixa não definida e bordas",()=>{
  const r=defaultIntelligenceSettings().roas;
  assert.equal(classifyRoas(1.1999,r),"critical");assert.equal(classifyRoas(1.2,r),"undefined");assert.equal(classifyRoas(1.3999,r),"undefined");
  assert.equal(classifyRoas(1.4,r),"attention");assert.equal(classifyRoas(1.8,r),"attention");assert.equal(classifyRoas(1.8001,r),"healthy");
});
test("faixas inválidas e mínimos não inteiros não são persistíveis",()=>{
  const s=defaultIntelligenceSettings();assert.equal(validIntelligenceSettings(s,5,25),true);
  assert.equal(validIntelligenceSettings({...s,bands:{...s.bands,cpm:{healthy:60,critical:50}}},5,25),false);
  assert.equal(validIntelligenceSettings({...s,minimums:{...s.minimums,visits:0}},5,25),false);
  assert.equal(validIntelligenceSettings({...s,minimums:{...s.minimums,days:1.5}},5,25),false);
  assert.equal(validLowTicket({...DEFAULT_LOW_TICKET,intelligence:{...s,cpvCriticalPct:4}}),false);
});
test("CPM saudável com fórmula, volume e referência; CPA financeiro prevalece",()=>{
  const a=analyze([row()],sales);
  assert.equal(metric(a,"cpm").status,"healthy");assert.match(metric(a,"cpm").reason,/R\$ 20,00/);
  assert.equal(metric(a,"cpa").status,"healthy");
  const expensive=analyze([row({spend:400})],sales);
  assert.equal(metric(expensive,"cpa").status,"critical");
  assert.equal(metric(expensive,"roas").status,"critical");
});
test("sem venda e cobertura incompleta: CPA indefinido e alerta de dados, não sugere pausa",()=>{
  const a=analyze([row()],[],profile(),{commercialConfirmed:false});
  assert.equal(metric(a,"cpa").value,null);
  assert.equal(metric(a,"cpa").status,"missing");
  assert.equal(metric(a,"roas").value,null);
  assert.equal(metric(a,"pagePurchase").status,"missing");
  assert.equal(a.recommendations[0].stage,"dados");
});
test("amostra pequena não vira classificação saudável/crítica",()=>{
  const a=analyze([row({impressions:30,linkClicks:2,outboundClicks:2,landingPageViews:1,initiateCheckout:1})],[checkout(1)]);
  assert.equal(metric(a,"cpm").status,"insufficient");assert.equal(metric(a,"cpa").status,"insufficient");
});
test("LPV/IC ausentes e cliques de saída parciais não geram classificação falsa",()=>{
  const a=analyze([row({lpvMeasured:false,icValueAvailable:false}),row({adId:"13",outboundClicks:null})],sales);
  assert.equal(metric(a,"cpv").value,null);assert.equal(metric(a,"cpi").value,null);assert.equal(metric(a,"pageCheckout").status,"missing");
  const b=analyze([row({outboundClicks:null})],sales);
  assert.equal(metric(b,"connect").status,"missing");assert.match(metric(b,"connect").sourceNote??"",/Aproximação/);
});
test("taxas superiores a 100% por eventos repetidos não são saudáveis",()=>{
  const a=analyze([row({landingPageViews:800,outboundClicks:500,initiateCheckout:900})],sales);
  assert.equal(metric(a,"connect").status,"missing");assert.equal(metric(a,"pageCheckout").status,"missing");
});
test("não somar alcance ou retenção de anúncios mistos",()=>{
  const a=analyze([row(),row({adId:"99",creativeFormat:"image",video3sViews:null})],sales);
  assert.equal(metric(a,"reach").value,null);assert.equal(metric(a,"frequency").status,"missing");assert.equal(metric(a,"hook").status,"missing");
});
test("granularidades sobrepostas não geram números duplicados",()=>{
  const a=analyze([row(),row({adId:null})],sales);
  assert.equal(metric(a,"cpm").value,null);assert.equal(metric(a,"cpm").status,"missing");
  assert.equal(a.recommendations[0].stage,"dados");
});
test("CPA e ROAS não parecem saudáveis sem receita líquida configurada",()=>{
  const a=analyze([row()],sales,profile({netRevenuePerOrder:null}));
  assert.equal(metric(a,"cpa").status,"undefined");assert.equal(metric(a,"roas").status,"undefined");
});
test("novas faixas e mínimos personalizáveis são utilizados",()=>{
  const cfg=defaultIntelligenceSettings();
  cfg.bands.cpm={healthy:10,critical:15};cfg.minimums.impressions=2000;
  const p=profile({benchmarks:{...DEFAULT_FINANCIAL_PROFILE.benchmarks,lowTicket:{...DEFAULT_LOW_TICKET,price:27.9,intelligence:cfg}}});
  assert.equal(metric(analyze([row()],sales,p),"cpm").status,"critical");
});
test("moeda diferente de BRL e cobertura histórica incompleta bloqueiam comparação",()=>{
  const a=analyze([row({currency:"USD"})],sales,profile(),{historicalGap:true});
  assert.equal(metric(a,"cpm").status,"missing"); assert.equal(metric(a,"roas").status,"missing");
});

test("simulação de homologação bloqueada fora da branch de preview",async()=>{
  const {isIntelligenceDemoPreview,demoOffer,demoIntelligence}=await import("@/lib/homologacao/intelligence-demo");
  assert.equal(isIntelligenceDemoPreview("production","feat/rrbfy-intelligence"),false);
  assert.equal(isIntelligenceDemoPreview("preview","main"),false);
  assert.equal(isIntelligenceDemoPreview("preview","feat/rrbfy-intelligence"),true);
  const p=demoOffer();
  const a=demoIntelligence(p,"bottleneck").analysis;assert.ok(a);
  assert.equal(metric(a,"connect").status,"critical");
  assert.equal(metric(a,"cpa").status,"critical");
  const b=demoIntelligence(p,"healthy").analysis;assert.ok(b);
  assert.equal(metric(b,"cpm").status,"healthy");
  assert.equal(metric(b,"cpa").status,"healthy");
  const c=demoIntelligence(p,"small").analysis;assert.ok(c);
  assert.equal(metric(c,"cpa").value,null);
});

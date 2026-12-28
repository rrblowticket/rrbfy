import type { DiagnosticRawMetaRow, ConsolidatedCheckout, ProductFinancialProfileInput } from "@/lib/diagnostico/types";
import { DEFAULT_FINANCIAL_PROFILE, computeProductEconomics } from "@/lib/diagnostico/profiles";
import { DEFAULT_LOW_TICKET } from "@/lib/diagnostico/low-ticket";
import { computeAggregatedMetrics } from "@/lib/diagnostico/engine";
import { evaluateCampaignIntelligence } from "@/lib/diagnostico/intelligence";

export function isIntelligenceDemoPreview(env: string | undefined, branch: string | undefined) {
  return env === "preview" && branch === "feat/rrbfy-intelligence";
}
export type DemoScenario = "healthy" | "bottleneck" | "small";
export function demoOffer(): ProductFinancialProfileInput {
  return { ...DEFAULT_FINANCIAL_PROFILE, productKey:"campaign:990000000010",productName:"Oferta ilustrativa · R$ 27,90",
    netRevenuePerOrder:22,additionalVariableCost:1,benchmarks:{...DEFAULT_FINANCIAL_PROFILE.benchmarks,
      lowTicket:{...DEFAULT_LOW_TICKET,price:27.90,rates:{...DEFAULT_LOW_TICKET.rates}}} };
}
const ids={adAccountId:"demo",campaignId:"990000000010",campaignName:"Campanha fictícia",adsetId:"990000000011",adsetName:"Conjunto fictício",adId:"990000000012",adName:"Criativo fictício"};
const dates=["2026-12-18","2026-12-19","2026-12-20"];
export function demoIntelligence(profile:ProductFinancialProfileInput,scenario:DemoScenario) {
  const small=scenario==="small",problem=scenario==="bottleneck";
  const rows:DiagnosticRawMetaRow[]=(small?dates.slice(0,1):dates).map(date=>({
    ...ids,currency:"BRL",date,spend:small?5:problem?100:40,impressions:small?100:2000,reach:small?80:1500,
    linkClicks:small?3:200,outboundClicks:small?3:180,landingPageViews:small?2:problem?90:168,
    lpvMeasured:true,addToCart:0,initiateCheckout:small?0:problem?6:40,icMeasured:true,icValueAvailable:true,
    creativeFormat:"video",video3sViews:small?15:700,thruplays:small?2:180,videoPlays:small?40:1000,videoP100:small?1:100,
  }));
  const sales:ConsolidatedCheckout[]=Array.from({length:small?0:problem?10:15},(_,i)=>({
    checkoutRootKey:"demo-"+i,platform:"hotmart",date:dates[i%3],createdAt:dates[i%3]+"T12:00:00Z",status:"approved",
    paymentMethod:"pix",grossTotal:27.9,netTotal:22,itemsCount:1,hasBumpOrUpsell:false,bumpItemsCount:0,mainProductName:"Oferta fictícia",
    parsedCampaignName:null,parsedCampaignId:ids.campaignId,parsedAdsetName:null,parsedAdsetId:ids.adsetId,parsedAdName:null,parsedAdId:ids.adId,
    hasAnyUtmOrTracking:true,matchedCampaignId:ids.campaignId,matchedAdsetId:ids.adsetId,matchedAdId:ids.adId,attributionState:"matched_entity",
  }));
  const summary=computeAggregatedMetrics({rows,exactCheckouts:sales,unattributedCheckouts:[]});
  const n=summary.exactCheckoutsApproved;
  const observed={count:n,gross:n?summary.exactGrossRevenue/n:null,net:n?summary.exactNetRevenue/n:null};
  const economics=computeProductEconomics(profile,summary.spend,summary.exactNetRevenue,n,observed.gross,observed.net);
  return {analysis:evaluateCampaignIntelligence({summary,rows,checkouts:sales,profile,economics,commercialConfirmed:!small,
    icTrackingConfigured:true,historicalGap:false,deliveryDays:rows.length,partialDay:small}),observed};
}

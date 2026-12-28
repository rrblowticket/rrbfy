import type { MetaLevel, MetaTableRow } from "@/lib/data/meta";
import { handleMetaManageGet, handleMetaManagePost, type AuditLogInput, type ManageServiceDeps } from "@/lib/meta/manage-service";
import { formatEffectiveStatusPtBr, resolveMetaBudgetOwnership, type MetaObjectLevel } from "@/lib/meta/management";

export const DEMO_DASHBOARD_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_ACCOUNT_RECORD_ID = "00000000-0000-4000-8000-000000000002";
const DEMO_ACCOUNT = "990000000001";
const DEMO_TOKEN = "SIMULACAO_LOCAL_SEM_TOKEN_META";
const ACCOUNT_NAME = "Conta de anúncios fictícia";
const DEMO_ORIGIN = "https://rrbfy-simulacao.invalid";

export function isMobileDemoPreview(env: string | undefined, branch: string | undefined): boolean {
  return env === "preview" && branch === "feat/rrbfy-mobile";
}

type DemoObject = {
  id: string;
  name: string;
  type: MetaObjectLevel;
  configured: "ACTIVE" | "PAUSED";
  campaignId: string | null;
  adsetId: string | null;
  daily: number | null;
  lifetime: number | null;
  spend: number;
  sales: number;
  revenue: number;
  impressions: number;
  clicks: number;
  ic: number;
};

const initialObjects: DemoObject[] = [
  { id:"990000000010",name:"Cavando o Poço · Prospecção (CBO)",type:"campaign",configured:"ACTIVE",campaignId:null,adsetId:null,daily:15000,lifetime:null,spend:92.40,sales:9,revenue:251.10,impressions:12500,clicks:286,ic:28 },
  { id:"990000000020",name:"Cavando o Poço · Teste de públicos (ABO)",type:"campaign",configured:"ACTIVE",campaignId:null,adsetId:null,daily:null,lifetime:null,spend:65.30,sales:5,revenue:139.50,impressions:9200,clicks:172,ic:19 },
  { id:"990000000030",name:"Remarketing · Campanha pausada",type:"campaign",configured:"PAUSED",campaignId:null,adsetId:null,daily:3000,lifetime:null,spend:18.50,sales:2,revenue:55.80,impressions:2600,clicks:57,ic:7 },
  { id:"990000000011",name:"Público amplo · CBO",type:"adset",configured:"ACTIVE",campaignId:"990000000010",adsetId:null,daily:null,lifetime:null,spend:92.40,sales:9,revenue:251.10,impressions:12500,clicks:286,ic:28 },
  { id:"990000000021",name:"Conjunto 01 · Público aberto (ABO)",type:"adset",configured:"ACTIVE",campaignId:"990000000020",adsetId:null,daily:5000,lifetime:null,spend:39.10,sales:4,revenue:111.60,impressions:5500,clicks:105,ic:13 },
  { id:"990000000022",name:"Conjunto 02 · Público de teste (ABO vitalício)",type:"adset",configured:"ACTIVE",campaignId:"990000000020",adsetId:null,daily:null,lifetime:20000,spend:26.20,sales:1,revenue:27.90,impressions:3700,clicks:67,ic:6 },
  { id:"990000000031",name:"Conjunto de remarketing",type:"adset",configured:"ACTIVE",campaignId:"990000000030",adsetId:null,daily:null,lifetime:null,spend:18.50,sales:2,revenue:55.80,impressions:2600,clicks:57,ic:7 },
  { id:"990000000111",name:"Criativo 01 · Recomeços",type:"ad",configured:"ACTIVE",campaignId:"990000000010",adsetId:"990000000011",daily:null,lifetime:null,spend:92.40,sales:9,revenue:251.10,impressions:12500,clicks:286,ic:28 },
  { id:"990000000211",name:"Criativo 02 · Apresentação do livro",type:"ad",configured:"ACTIVE",campaignId:"990000000020",adsetId:"990000000021",daily:null,lifetime:null,spend:39.10,sales:4,revenue:111.60,impressions:5500,clicks:105,ic:13 },
  { id:"990000000221",name:"Criativo 03 · Oferta de teste",type:"ad",configured:"ACTIVE",campaignId:"990000000020",adsetId:"990000000022",daily:null,lifetime:null,spend:26.20,sales:1,revenue:27.90,impressions:3700,clicks:67,ic:6 },
  { id:"990000000311",name:"Criativo 04 · Remarketing",type:"ad",configured:"ACTIVE",campaignId:"990000000030",adsetId:"990000000031",daily:null,lifetime:null,spend:18.50,sales:2,revenue:55.80,impressions:2600,clicks:57,ic:7 },
];

function effectiveStatus(obj: DemoObject, objects: DemoObject[]): string {
  if (obj.configured === "PAUSED") return "PAUSED";
  if (obj.campaignId && objects.find((p) => p.id === obj.campaignId)?.configured === "PAUSED") return "CAMPAIGN_PAUSED";
  if (obj.adsetId && objects.find((p) => p.id === obj.adsetId)?.configured === "PAUSED") return "ADSET_PAUSED";
  return "ACTIVE";
}

function toRow(obj: DemoObject, objects: DemoObject[]): MetaTableRow {
  const effective = effectiveStatus(obj, objects);
  const status = formatEffectiveStatusPtBr(effective, obj.configured);
  const campaign = objects.find((p) => p.id === obj.campaignId);
  const budget = resolveMetaBudgetOwnership({
    objectType:obj.type,objectId:obj.id,objectName:obj.name,accountId:DEMO_ACCOUNT,currency:"BRL",
    configuredStatus:obj.configured,effectiveStatus:effective,dailyBudget:obj.daily,lifetimeBudget:obj.lifetime,
    parentCampaign:campaign ? {id:campaign.id,name:campaign.name,dailyBudget:campaign.daily,lifetimeBudget:campaign.lifetime} : null,
  });
  const profit = Math.round((obj.revenue - obj.spend)*100)/100;
  const ratio = (a:number,b:number) => b > 0 ? a/b : null;
  return {
    id:obj.id,externalId:obj.id,name:obj.name,status:status.isPaused?"paused":status.hasIssue?"with_issues":"active",
    effectiveStatus:effective,statusLabelPtBr:status.label,accountId:DEMO_ACCOUNT_RECORD_ID,externalAccountId:DEMO_ACCOUNT,accountName:ACCOUNT_NAME,
    campaignId:obj.campaignId,adsetId:obj.adsetId,thumbnailUrl:null,budget:budget.currentBudgetMajor,
    budgetType:budget.strategy==="unknown"?null:budget.strategy,lastUpdatedAt:null,cardCycle:null,creditCard:null,accountStatusLabel:null,accountTotalSpent:null,
    sales:obj.sales,individualSales:obj.sales,cpa:ratio(obj.spend,obj.sales),productCosts:0,spend:obj.spend,revenue:obj.revenue,grossRevenue:obj.revenue,profit,
    roas:ratio(obj.revenue,obj.spend),margin:ratio(profit*100,obj.revenue),roi:ratio(profit*100,obj.spend),
    ic:obj.ic,cpi:ratio(obj.spend,obj.ic),cpc:ratio(obj.spend,obj.clicks),ctr:ratio(obj.clicks*100,obj.impressions),cpm:ratio(obj.spend*1000,obj.impressions),
    impressions:obj.impressions,linkClicks:obj.clicks,pageViews:Math.floor(obj.clicks*.94),costPerPageView:ratio(obj.spend,Math.floor(obj.clicks*.94)),
    reach:Math.floor(obj.impressions*.8),frequency:ratio(obj.impressions,Math.floor(obj.impressions*.8)),conversations:0,costPerConversation:null,bidCap:null,minSpend:null,maxSpend:null,
  };
}

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type":"application/json" } });
}

/**
 * Completely local simulator. Real management service executes its guards and
 * confirmation reads, but ALL graph requests are handled by the closed mock.
 * Nothing is stored in Supabase, sent to Meta, or shared between sessions.
 */
export function createMobileDemoSession() {
  const objects = initialObjects.map((obj) => ({...obj}));
  const audit: AuditLogInput[] = [];

  const mockGraph: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== "https://graph.facebook.com" ||
        new Headers(init?.headers).get("Authorization") !== `Bearer ${DEMO_TOKEN}`) {
      throw new Error("Origem ou credencial fora da simulação");
    }
    const id = url.pathname.split("/").at(-1);
    const method = init?.method ?? "GET";
    if (id === `act_${DEMO_ACCOUNT}` && method === "GET") return json({currency:"BRL"});
    const obj = objects.find((item) => item.id === id);
    if (!obj) return json({error:{code:100,error_user_msg:"Objeto fictício não encontrado"}},404);
    if (method === "POST") {
      const params = new URLSearchParams(String(init?.body ?? ""));
      if (params.size !== 1) return json({error:{code:100}},400);
      const nextStatus = params.get("status");
      if (nextStatus === "ACTIVE" || nextStatus === "PAUSED") obj.configured=nextStatus;
      else if (params.has("daily_budget") && obj.daily !== null) {
        const n=Number(params.get("daily_budget"));
        if (!Number.isSafeInteger(n) || n<=0) return json({error:{code:100}},400);
        obj.daily=n;
      } else if (params.has("lifetime_budget") && obj.lifetime !== null) {
        const n=Number(params.get("lifetime_budget"));
        if (!Number.isSafeInteger(n) || n<=0) return json({error:{code:100}},400);
        obj.lifetime=n;
      } else return json({error:{code:100}},400);
      return json({success:true});
    }
    if (method !== "GET") return json({error:{code:100}},405);
    return json({
      id:obj.id,name:obj.name,account_id:DEMO_ACCOUNT,status:obj.configured,effective_status:effectiveStatus(obj,objects),
      campaign_id:obj.campaignId,adset_id:obj.adsetId,daily_budget:obj.daily,lifetime_budget:obj.lifetime,
      ...(obj.type === "ad" ? {creative:{ id:`creative-${obj.id}`, title:"Um novo capítulo começa aqui",
        body:"Exemplo de criativo para visualizar a gestão mobile. Não é um anúncio real.",
        image_url:DEMO_CREATIVE_IMAGE, object_story_spec:{link_data:{description:"Material fictício · homologação RRBfy"}} }} : {}),
    });
  };
  const deps: ManageServiceDeps = {
    userId:"usuario-ficticio",
    resolveDashboard:async (id) => id === DEMO_DASHBOARD_ID ? id : null,
    resolveScopedAccount:async ({userId,dashboardId,accountRecordId,externalAccountId}) =>
      userId === "usuario-ficticio" && dashboardId === DEMO_DASHBOARD_ID &&
      accountRecordId === DEMO_ACCOUNT_RECORD_ID && externalAccountId === DEMO_ACCOUNT
      ? {recordId:DEMO_ACCOUNT_RECORD_ID,externalAccountId:DEMO_ACCOUNT,accountName:ACCOUNT_NAME,accessToken:DEMO_TOKEN}
      : null,
    writeAuditLog:async (entry) => {audit.push(entry);return {ok:true};},
    fetchImpl:mockGraph,
  };
  const request: typeof fetch = async (input, init) => {
    // Do not forward anything: allow only the local management contract.
    const url = new URL(String(input), DEMO_ORIGIN);
    if (url.origin !== DEMO_ORIGIN || url.pathname !== "/api/meta/manage") return json({ok:false,error:"Rota fora da simulação."},403);
    const method=init?.method ?? "GET";
    if (method!=="GET" && method!=="POST") return json({ok:false,error:"Método inválido."},405);
    const result = method==="POST"
      ? await handleMetaManagePost(JSON.parse(String(init?.body ?? "{}")),deps)
      : await handleMetaManageGet(url,deps);
    // A successful local read-back is not an acknowledgement from real Meta.
    const body: Record<string, unknown> = {...result.body, simulated:true};
    if (body.ok) delete body.confirmedFromMeta;
    return json(body,result.status);
  };
  function rows(): Record<MetaLevel,MetaTableRow[]> {
    const campaigns=objects.filter(o=>o.type==="campaign");
    const sum=(key:"spend"|"revenue"|"sales"|"impressions"|"clicks"|"ic")=>campaigns.reduce((n,o)=>n+o[key],0);
    const account=toRow({id:DEMO_ACCOUNT,name:ACCOUNT_NAME,type:"campaign",configured:"ACTIVE",campaignId:null,adsetId:null,daily:null,lifetime:null,spend:sum("spend"),revenue:sum("revenue"),sales:sum("sales"),impressions:sum("impressions"),clicks:sum("clicks"),ic:sum("ic")},objects);
    return {accounts:[{...account,budgetType:null,accountStatusLabel:"Conta fictícia",accountTotalSpent:account.spend}],
      campaigns:campaigns.map(o=>toRow(o,objects)),adsets:objects.filter(o=>o.type==="adset").map(o=>toRow(o,objects)),ads:objects.filter(o=>o.type==="ad").map(o=>toRow(o,objects))};
  }
  return {request,rows,auditCount:()=>audit.length};
}

// Original local demo graphic embedded in the fixture; no external asset requests.
const DEMO_CREATIVE_IMAGE = "data:image/webp;base64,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";

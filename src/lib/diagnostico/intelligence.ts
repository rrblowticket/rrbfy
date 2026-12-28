import { classifyBand, classifyRoas, type Band, type IntelligenceSettings, type MetricStatus, type SampleKey } from "./intelligence-config";
import { lowTicketInputs, resolveIntelligenceSettings } from "./low-ticket";
import { METRIC_CATALOG, STAGE_NAMES, type MetricId, type MetricStage, type MetricUnit } from "./metric-catalog";
import { safeRatio } from "./math";
import type { AggregatedMetrics, ConsolidatedCheckout, DiagnosticRawMetaRow, ProductFinancialEconomics, ProductFinancialProfileInput } from "./types";

export type IntelligenceMetric = {
  id: MetricId; value: number | null; status: MetricStatus; reference: string;
  reason: string; calculation: string; sample: string; sourceNote?: string;
};
export type IntelligenceRecommendation = { stage: MetricStage | "dados"; title: string; evidence: string; action: string; reassess: string };
export type CampaignIntelligence = {
  version: "2.0"; configured: boolean; ticket: number | null; ticketSource: "observed" | "manual" | "missing";
  metrics: IntelligenceMetric[]; recommendations: IntelligenceRecommendation[]; warnings: string[];
};
export const STATUS_LABELS: Record<MetricStatus,string> = {
  healthy:"Saudável", attention:"Atenção", critical:"Crítico", undefined:"Faixa não definida",
  insufficient:"Amostra pequena", missing:"Não confirmado", informational:"Informativo",
};
export function formatIntelligenceValue(value: number | null, unit: MetricUnit): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const n = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, minimumFractionDigits: unit === "brl" ? 2 : 0 }).format(value);
  return unit === "brl" ? "R$ " + n : unit === "pct" ? n + "%" : unit === "multiple" ? n + "x" : unit === "seconds" ? n + "s" : n;
}
const brl = (v: number | null) => formatIntelligenceValue(v, "brl");
const pct = (v: number | null) => formatIntelligenceValue(v, "pct");
const count = (v: number | null) => formatIntelligenceValue(v, "count");
const f = (id: MetricId, v: number | null) => formatIntelligenceValue(v, METRIC_CATALOG[id].unit);
const numberOrNull = (v: number | null | undefined): number | null => typeof v === "number" && Number.isFinite(v) ? v : null;

export function evaluateCampaignIntelligence(input: {
  summary: AggregatedMetrics; rows: DiagnosticRawMetaRow[]; checkouts: ConsolidatedCheckout[];
  profile: ProductFinancialProfileInput; economics: ProductFinancialEconomics;
  commercialConfirmed: boolean; icTrackingConfigured: boolean; historicalGap: boolean;
  deliveryDays: number; partialDay: boolean;
}): CampaignIntelligence | null {
  const { summary: s, rows, checkouts, profile, economics: e } = input;
  const settings = resolveIntelligenceSettings(profile);
  const base = lowTicketInputs(profile, s.exactCheckoutsApproved,
    safeRatio(s.exactGrossRevenue, s.exactCheckoutsApproved), safeRatio(s.exactNetRevenue, s.exactCheckoutsApproved));
  if (!settings || !base || !profile.benchmarks.lowTicket) return null;
  const rules = profile.benchmarks.lowTicket.rates;
  const referenceTicket = base.ticket;
  const warnings: string[] = [];
  const out: IntelligenceMetric[] = [];
  const deliveryRows = rows.filter(r => r.impressions > 0 || r.spend > 0 || r.linkClicks > 0 || r.landingPageViews > 0 || (r.initiateCheckout ?? 0) > 0);
  const mediaConfirmed = deliveryRows.length > 0;
  const brlScope = rows.every(r => !r.currency || r.currency === "BRL");
  const granular = new Map<string, Set<"detail" | "aggregate">>();
  for (const r of deliveryRows) {
    const key = r.adAccountId + ":" + r.campaignId + ":" + r.date;
    const set = granular.get(key) ?? new Set();
    set.add(r.adId ? "detail" : "aggregate"); granular.set(key, set);
  }
  const duplicateLevel = [...granular.values()].some(v => v.size > 1);
  const mediaProblem = duplicateLevel ? "Há entrega agregada e detalhada no mesmo dia; a soma pode duplicar métricas." :
    !mediaConfirmed ? "Nenhuma entrega registrada no recorte." : null;
  if (mediaProblem) warnings.push(mediaProblem);
  if (!brlScope) warnings.push("Há moeda diferente de BRL; comparações monetárias ficam indisponíveis.");
  const commerceOK = input.commercialConfirmed && !input.historicalGap;
  if (!commerceOK) warnings.push("Cobertura comercial/UTM não confirmada integralmente neste recorte. Não conclua que faltaram vendas.");
  if (input.partialDay) warnings.push("Dia em andamento: aguarde a maturação dos eventos e pagamentos.");
  if (base.ticket === null) warnings.push("Informe o preço ou ticket médio para calcular CPV, CPI e CPA de referência.");
  if (e.isUnviable) warnings.push(e.unviableReason ?? "Receita e custos configurados não permitem a margem desejada.");
  else if (e.cpaTarget === null) warnings.push("Meta financeira não confirmada. Informe a receita líquida e os custos da oferta.");
  const visitsOK = mediaConfirmed && !duplicateLevel && deliveryRows.every(r => r.lpvMeasured !== false) && s.lpv > 0;
  const outboundOK = mediaConfirmed && deliveryRows.every(r => numberOrNull(r.outboundClicks) !== null);
  const connectDenom = outboundOK ? s.outboundClicks : s.linkClicks;
  const icOK = mediaConfirmed && !duplicateLevel && deliveryRows.every(r => r.icValueAvailable !== false && r.icMeasured !== false && numberOrNull(r.initiateCheckout) !== null) &&
    (s.ic > 0 || (input.icTrackingConfigured && deliveryRows.every(r => r.icMeasured === true)));
  if (!icOK && mediaConfirmed) warnings.push("Medição de InitiateCheckout incompleta ou sem confirmação explícita para zero eventos.");
  if (!visitsOK && mediaConfirmed) warnings.push("LPV indisponível ou zero sem comprovação de medição; valide o carregamento e o rastreamento.");
  const videoOnly = mediaConfirmed && deliveryRows.every(r => r.creativeFormat?.toLowerCase() === "video" || (!r.creativeFormat && (r.video3sViews ?? 0) > 0));
  const videoAvailable = <K extends keyof DiagnosticRawMetaRow>(key: K) =>
    videoOnly && deliveryRows.every(r => numberOrNull(r[key] as number | null | undefined) !== null);
  const reach = !duplicateLevel && deliveryRows.length === 1 && s.reachDeduplicated !== null ? s.reachDeduplicated : null;
  const commerceProblem = commerceOK ? null : "Existem dados de venda que podem não estar vinculados ou cobertos. Atribuição precisa ser validada antes de classificar.";
  const pageProblem = visitsOK ? null : "LPV não confirmado. Não é possível atribuir o resultado à página.";
  const checkoutProblem = icOK ? null : "Evento IC não confirmado em todo o recorte.";
  const monetaryProblem = !brlScope ? "Não há conversão de moeda disponível para aplicar referências BRL." : null;
  const minima = settings.minimums;
  const sampleLabels: Record<SampleKey,string> = { impressions:"impressões", clicks:"cliques", visits:"LPVs", checkouts:"ICs", purchases:"compras", videoViews:"views de 3s", days:"dias de entrega" };
  type Sample = [SampleKey, number];
  type Eval = {
    id: MetricId; value: number | null; calculation: string; samples?: Sample[]; issue?: string | null;
    band?: Band; direction?: "lower"|"higher"; inclusive?: boolean; reference?: string;
    classify?: (value: number) => { status: MetricStatus; reason?: string };
    informational?: boolean; validRate?: boolean; sourceNote?: string;
  };
  function add(a: Eval) {
    const { id, band } = a;
    const value = numberOrNull(a.value);
    const samples = a.samples ?? [];
    const sample = samples.length ? samples.map(([k,n]) => count(n) + "/" + count(minima[k]) + " " + sampleLabels[k]).join(" · ") : "Sem faixa de volume para este indicador.";
    const bandText = band ? (a.direction === "lower"
      ? "Saudável " + (a.inclusive ? "≤ " : "< ") + f(id,band.healthy) + (band.critical !== null ? "; crítico > " + f(id,band.critical) : "; acima: atenção")
      : "Saudável " + (a.inclusive ? "≥ " : "> ") + f(id,band.healthy) + (band.critical !== null ? "; crítico < " + f(id,band.critical) : "; abaixo: atenção")) : "";
    const reference = a.reference ?? (bandText || "Sem referência universal.");
    const issue = mediaProblem ?? a.issue ?? null;
    let status: MetricStatus, reason: string;
    if (issue) { status = "missing"; reason = issue; }
    else if (value === null) { status = samples.some(([k,n]) => n < minima[k]) ? "insufficient" : "missing"; reason = "Sem denominador ou valor disponível para calcular."; }
    else if (a.validRate && (value < 0 || value > 100)) { status = "missing"; reason = "Eventos fora da faixa 0–100%. Podem existir repetições ou janelas de atribuição diferentes; confira antes de interpretar."; }
    else if (samples.some(([k,n]) => n < minima[k])) { status = "insufficient"; reason = "Valor observado, mas volume abaixo do mínimo configurado: " + sample + "."; }
    else if (a.informational) { status = "informational"; reason = "Valor observado; não há uma faixa universal confiável para classificá-lo."; }
    else {
      const custom = a.classify?.(value);
      status = custom?.status ?? (band && a.direction ? classifyBand(value,band,a.direction,a.inclusive) : "undefined");
      reason = custom?.reason ?? f(id,value) + (status === "healthy" ? " está dentro da faixa saudável." : status === "critical" ? " ultrapassa o limite crítico." : status === "attention" ? " está na faixa de atenção." : " não possui faixa definida.") + " " + reference + ".";
    }
    out.push({ id, value: duplicateLevel || (a.issue===commerceProblem && !commerceOK && value===0) ? null : value, status, reference, reason, calculation: a.calculation, sample, sourceNote: a.sourceNote });
  }
  const impr: Sample[] = [["impressions",s.impressions]];
  const clicks: Sample[] = [["clicks",s.linkClicks]];
  const visits: Sample[] = [["visits",s.lpv]];
  const check: Sample[] = [["checkouts",s.ic]];
  const buys: Sample[] = [["purchases",s.exactCheckoutsApproved]];
  const longBuys: Sample[] = [...buys,["days",input.deliveryDays]];
  const bands = settings.bands;
  add({id:"cpm",value:safeRatio(s.spend,s.impressions,1000),calculation:brl(s.spend)+" ÷ "+count(s.impressions)+" × 1.000",samples:impr,band:bands.cpm,direction:"lower",issue:monetaryProblem});
  add({id:"ctr",value:safeRatio(s.linkClicks,s.impressions,100),calculation:count(s.linkClicks)+" ÷ "+count(s.impressions)+" × 100",samples:impr,band:bands.ctr,direction:"higher",inclusive:true,validRate:true});
  add({id:"cpc",value:safeRatio(s.spend,s.linkClicks),calculation:brl(s.spend)+" ÷ "+count(s.linkClicks),samples:clicks,band:bands.cpc,direction:"lower",inclusive:true,issue:monetaryProblem});
  add({id:"reach",value:reach,calculation:reach === null ? "Alcance único da campanha não disponível neste recorte." : count(reach),informational:true,issue:reach===null?"Alcance deduplicado por campanha e período não disponível. Não somamos pessoas de diferentes anúncios/dias.":null});
  add({id:"frequency",value:safeRatio(s.impressions,reach),calculation:count(s.impressions)+" ÷ "+count(reach),samples:impr,band:bands.frequency,direction:"lower",inclusive:true,issue:reach===null?"Sem alcance deduplicado no recorte.":null});
  function ticketBand(key:"cpv"|"cpi", criticalPct:number|null): Band | undefined {
    if (referenceTicket === null) return undefined;
    return { healthy:referenceTicket * rules[key]/100, critical:criticalPct===null?null:referenceTicket*criticalPct/100 };
  }
  add({id:"cpv",value:visitsOK?safeRatio(s.spend,s.lpv):null,calculation:brl(s.spend)+" ÷ "+count(s.lpv),samples:visits,band:ticketBand("cpv",settings.cpvCriticalPct),direction:"lower",issue:monetaryProblem??pageProblem,reference:base.ticket===null?"Cadastre o ticket médio.": "Saudável < "+brl(base.ticket*rules.cpv/100)+" ("+pct(rules.cpv)+" do ticket); crítico > "+brl(base.ticket*settings.cpvCriticalPct/100)+" ("+pct(settings.cpvCriticalPct)+")."});
  add({id:"connect",value:visitsOK?safeRatio(s.lpv,connectDenom,100):null,calculation:count(s.lpv)+" ÷ "+count(connectDenom)+" × 100",samples:[["clicks",connectDenom??0]],band:bands.connect,direction:"higher",validRate:true,issue:pageProblem??(!outboundOK?"Cliques de saída incompletos. O valor por cliques de link é apenas aproximação, sem classificação.":null),sourceNote:outboundOK?undefined:"Aproximação: LPV ÷ cliques de link, não cliques de saída."});
  add({id:"visits",value:visitsOK?s.lpv:null,calculation:count(s.lpv),informational:true,issue:pageProblem});
  add({id:"pageCheckout",value:icOK&&visitsOK?safeRatio(s.ic,s.lpv,100):null,calculation:count(s.ic)+" ÷ "+count(s.lpv)+" × 100",samples:visits,band:bands.pageCheckout,direction:"higher",validRate:true,issue:pageProblem??checkoutProblem});
  add({id:"pagePurchase",value:visitsOK?safeRatio(s.exactCheckoutsApproved,s.lpv,100):null,calculation:count(s.exactCheckoutsApproved)+" ÷ "+count(s.lpv)+" × 100",samples:[...visits,["days",input.deliveryDays]],band:bands.pagePurchase,direction:"higher",validRate:true,issue:pageProblem??commerceProblem});
  add({id:"checkouts",value:icOK?s.ic:null,calculation:icOK?count(s.ic):"Não confirmado",informational:true,issue:checkoutProblem});
  add({id:"cpi",value:icOK?safeRatio(s.spend,s.ic):null,calculation:brl(s.spend)+" ÷ "+count(s.ic),samples:check,band:ticketBand("cpi",settings.cpiCriticalPct),direction:"lower",inclusive:true,issue:monetaryProblem??checkoutProblem,reference:base.ticket===null?"Cadastre o ticket médio.":"Saudável ≤ "+brl(base.ticket*rules.cpi/100)+" ("+pct(rules.cpi)+" do ticket)"+(settings.cpiCriticalPct!==null?"; crítico > "+brl(base.ticket*settings.cpiCriticalPct/100):"; acima: atenção")});
  add({id:"checkoutPurchase",value:icOK?safeRatio(s.exactCheckoutsApproved,s.ic,100):null,calculation:count(s.exactCheckoutsApproved)+" ÷ "+count(s.ic)+" × 100",samples:[...check,["days",input.deliveryDays]],band:bands.checkoutPurchase,direction:"higher",validRate:true,issue:checkoutProblem??commerceProblem});
  add({id:"bump",value:s.exactBumpRate,calculation:count(s.exactBumpCheckouts)+" ÷ "+count(s.exactCheckoutsApproved)+" × 100",samples:buys,band:bands.bump,direction:"higher",validRate:true,issue:commerceProblem,sourceNote:"Bump e upsell estão consolidados; não há medição de order bump isolada."});
  const knownStatuses=checkouts.filter(c=>c.attributionState==="matched_entity"&&c.status!=="other").length;
  add({id:"approval",value:safeRatio(s.exactCheckoutsApproved,knownStatuses,100),calculation:count(s.exactCheckoutsApproved)+" ÷ "+count(knownStatuses)+" × 100",informational:true,issue:commerceProblem,validRate:true});
  const cpaIdeal = base.ticket === null ? null : base.ticket*rules.cpaIdeal/100;
  const cpaAcceptable = base.ticket === null ? null : base.ticket*rules.cpaAcceptable/100;
  const cpaAttention = base.ticket === null ? null : base.ticket*rules.cpaAttention/100;
  add({id:"cpa",value:safeRatio(s.spend,s.exactCheckoutsApproved),calculation:brl(s.spend)+" ÷ "+count(s.exactCheckoutsApproved),samples:longBuys,issue:monetaryProblem??commerceProblem,
    reference:"Ideal ≤ "+brl(cpaIdeal)+"; aceitável ≤ "+brl(cpaAcceptable)+"; atenção ≤ "+brl(cpaAttention)+"; alvo financeiro "+brl(e.cpaTarget)+"; equilíbrio "+brl(e.cpaBreakEven)+".",
    classify(value){
      if(e.isUnviable) return {status:"critical",reason:"Custos e margem configurados não permitem um CPA viável."};
      if(e.cpaBreakEven!==null&&value>e.cpaBreakEven) return {status:"critical",reason:brl(value)+" está acima do ponto de equilíbrio ("+brl(e.cpaBreakEven)+")."};
      if(e.cpaTarget===null) return {status:"undefined",reason:"Sem meta financeira confirmada. Referências percentuais não demonstram lucro."};
      if(value<=e.cpaTarget) return {status:"healthy",reason:brl(value)+" está dentro do CPA alvo efetivo de "+brl(e.cpaTarget)+"."};
      if(cpaAttention!==null&&value>cpaAttention) return {status:"critical",reason:brl(value)+" supera a faixa de atenção de "+brl(cpaAttention)+" e o CPA alvo."};
      return {status:"attention",reason:brl(value)+" supera o CPA alvo "+brl(e.cpaTarget)+(cpaAcceptable!==null&&value<=cpaAcceptable?", embora dentro da referência percentual aceitável.":".")};
    }});
  add({id:"ticket",value:safeRatio(s.exactGrossRevenue,s.exactCheckoutsApproved),calculation:brl(s.exactGrossRevenue)+" ÷ "+count(s.exactCheckoutsApproved),samples:buys,informational:true,issue:monetaryProblem??commerceProblem});
  const roas = settings.roas;
  add({id:"roas",value:safeRatio(s.exactNetRevenue,s.spend),calculation:brl(s.exactNetRevenue)+" ÷ "+brl(s.spend),samples:longBuys,issue:monetaryProblem??commerceProblem,
    reference:"Saudável > "+f("roas",roas.healthy)+"; atenção "+f("roas",roas.attentionMin)+" a "+f("roas",roas.healthy)+"; crítico < "+f("roas",roas.criticalBelow)+"; equilíbrio "+f("roas",e.roasBreakEven)+"; meta "+f("roas",e.roasTarget)+".",
    classify(value){
      const generic=classifyRoas(value,roas);
      if(e.isUnviable || (e.roasBreakEven!==null&&value<e.roasBreakEven)) return {status:"critical",reason:f("roas",value)+" está abaixo do retorno de equilíbrio ou a receita configurada é inviável."};
      if(e.roasTarget===null) return {status:generic==="healthy"?"undefined":generic,reason:"Sem ROAS financeiro alvo; referência genérica não confirma lucro. "+STATUS_LABELS[generic]+" pela faixa inicial."};
      if(generic==="undefined") return {status:"undefined",reason:"Valor entre "+f("roas",roas.criticalBelow)+" e "+f("roas",roas.attentionMin)+" (limite superior excluído): faixa não definida."};
      if(value<e.roasTarget&&generic==="healthy") return {status:"attention",reason:f("roas",value)+" supera a referência genérica, mas está abaixo do retorno necessário de "+f("roas",e.roasTarget)+"."};
      return {status:generic};
    }});
  const costIssue=commerceProblem??monetaryProblem??(e.isPartialCostMode?"Custos extras não confirmados; resultado parcial, sem classificação de rentabilidade.":null);
  add({id:"roi",value:safeRatio(e.contributionResult,e.totalEffectiveMediaCost,100),calculation:brl(e.contributionResult)+" ÷ "+brl(e.totalEffectiveMediaCost)+" × 100",samples:longBuys,issue:costIssue,informational:true});
  add({id:"margin",value:e.realizedMarginPct,calculation:brl(e.contributionResult)+" ÷ "+brl(s.exactNetRevenue)+" × 100",samples:longBuys,issue:costIssue,
    reference:"Saudável ≥ "+pct(profile.targetMarginPct)+"; crítico < 0%.",
    classify(value){return {status:value<0?"critical":value>=profile.targetMarginPct?"healthy":"attention"};}});
  const view3=videoAvailable("video3sViews")?s.video3sViews:null;
  const thru=videoAvailable("thruplays")?s.thruplays:null;
  const plays=videoAvailable("videoPlays")?s.videoPlays:null;
  const ended=videoAvailable("videoP100")?s.videoP100:null;
  const videoIssue=!videoOnly?"Recorte inclui imagens, formatos desconhecidos ou mistos; analise a retenção por criativo de vídeo.":null;
  add({id:"hook",value:safeRatio(view3,s.impressions,100),calculation:count(view3)+" ÷ "+count(s.impressions)+" × 100",samples:impr,band:bands.hook,direction:"higher",inclusive:true,validRate:true,issue:videoIssue??(view3===null?"Views de 3s incompletas.":null)});
  add({id:"hold",value:safeRatio(thru,view3,100),calculation:count(thru)+" ÷ "+count(view3)+" × 100",samples:[["videoViews",view3??0]],band:bands.hold,direction:"higher",inclusive:true,validRate:true,issue:videoIssue??(thru===null||view3===null?"ThruPlays ou views de 3s incompletas.":null)});
  add({id:"videoCompletion",value:safeRatio(ended,plays,100),calculation:count(ended)+" ÷ "+count(plays)+" × 100",samples:[["videoViews",view3??0]],informational:true,validRate:true,issue:videoIssue??(plays===null||ended===null?"Reproduções ou views 100% incompletas.":null)});

  return {version:"2.0",configured:!!profile.id,ticket:base.ticket,ticketSource:base.ticket===null?"missing":base.observed?"observed":"manual",
    metrics:out,recommendations:prioritize(out, settings, { commerceOK, mediaProblem, icOK, visitsOK, unviable:e.isUnviable, partialDay:input.partialDay }),warnings};
}

function prioritize(metrics: IntelligenceMetric[], settings: IntelligenceSettings, q: {commerceOK:boolean;mediaProblem:string|null;icOK:boolean;visitsOK:boolean;unviable:boolean;partialDay:boolean}): IntelligenceRecommendation[] {
  const recs:IntelligenceRecommendation[]=[];
  if(q.mediaProblem) return [{stage:"dados",title:"Confira os dados antes de decidir",evidence:q.mediaProblem,action:"Sincronize e revise o período; confirme se a entrega está disponível.",reassess:"Quando as métricas do recorte estiverem disponíveis."}];
  if(!q.commerceOK||!q.icOK||!q.visitsOK) recs.push({stage:"dados",title:"Confirme o rastreamento antes de decidir sobre dinheiro",evidence:[!q.commerceOK?"Compras/UTMs não confirmadas":null,!q.icOK?"IC não confirmado":null,!q.visitsOK?"LPV não confirmado":null].filter(Boolean).join(" · "),action:"Verifique os eventos de página, checkout e o recebimento do webhook, conforme o indicador indisponível.",reassess:"Após confirmar as fontes e atualizar os dados."});
  if(q.unviable) recs.push({stage:"financeiro",title:"Revise a configuração financeira",evidence:"Margem planejada e custos não permitem CPA viável.",action:"Confira receita líquida, taxas e custos por compra antes de usar qualquer referência de CPA.",reassess:"Quando o CPA de equilíbrio e o alvo estiverem disponíveis."});
  const order:MetricId[]=["hook","ctr","connect","cpv","pageCheckout","cpi","checkoutPurchase","pagePurchase","cpa","roas","margin","cpm","cpc","bump","hold","frequency"];
  const seen=new Set(recs.map(r=>r.stage));
  // Pick independent, observable bottlenecks; a critical metric outranks attention.
  for(const severity of ["critical","attention"] as const) for(const id of order){
    if(recs.length>=3) break;
    const m=metrics.find(v=>v.id===id&&v.status===severity);
    if(!m)continue;
    const d=METRIC_CATALOG[id];
    if(seen.has(d.stage))continue;
    seen.add(d.stage);
    recs.push({stage:d.stage,title:STAGE_NAMES[d.stage]+": investigar "+d.shortName,evidence:m.reason,action:d.action,reassess:"Após novo volume suficiente no indicador ("+m.sample+") e nova janela de entrega. Altere uma variável por vez."});
  }
  if(!recs.length){
    const insufficient=metrics.filter(m=>m.status==="insufficient"&&METRIC_CATALOG[m.id].main);
    recs.push({stage:"dados",title:insufficient.length?"Aguarde mais dados":"Nenhum gargalo confirmado nas métricas avaliadas",evidence:insufficient.length?insufficient.slice(0,3).map(m=>METRIC_CATALOG[m.id].shortName+": "+m.sample).join(" · "):"Ausência de alertas não comprova causalidade nem garante rentabilidade.",action:"Mantenha a observação e compare com a linha de base da oferta; não faça alterações automáticas.",reassess:"Ao atingir os mínimos configurados: "+settings.minimums.purchases+" compras e "+settings.minimums.days+" dias para avaliar resultado financeiro."});
  }
  return recs.slice(0,3).map(r=>q.partialDay?{...r,reassess:r.reassess+" Dia em andamento: confirme novamente após o fechamento."}:r);
}

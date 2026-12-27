import { runInNewContext } from "node:vm";
import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";

export type Finding = { id: string; title: string; status: "pass" | "warning" | "unknown"; detail: string; examples?: string[] };
export type DiagnosticResult = { page: string; checkedAt: string; findings: Finding[]; mode: "html-simulation" };
export type PixelSettings = { id: string; pixel_id: string; status: string; delivery_method: string; ic_enabled?: boolean | null; ic_rule_type?: string | null; ic_button_text?: string | null };

const MARKERS = {utm_source:"RRBFY_DIAG",utm_campaign:"DiagnosticoPagina",utm_medium:"ConjuntoDiagnostico",utm_content:"AnuncioDiagnostico",utm_term:"TesteIsolado"};
export function diagnosticUrl(url: URL) {
  const result = new URL(url.href);
  for (const [k,v] of Object.entries(MARKERS)) result.searchParams.set(k,v);
  return result;
}

type Element = { tag: string; attrs: Record<string,string>; text: string };
type Snapshot = { scripts: Element[]; controls: Element[]; baseHref?: string; metaRefresh: boolean };
const clean = (s: string) => s.replace(/\s+/g," ").trim().slice(0,120);
function entities(s: string) {
  return s.replace(/&(?:#(x[\da-f]+|\d+)|(amp|quot|apos|lt|gt|nbsp));/gi,(original, number, name) => {
    if (number) {
      const n = number[0].toLowerCase() === "x" ? parseInt(number.slice(1),16) : Number(number);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : original;
    }
    return ({amp:"&",quot:'"',apos:"'",lt:"<",gt:">",nbsp:" "} as Record<string,string>)[String(name).toLowerCase()] ?? original;
  });
}
function attrsFrom(raw: string) {
  const attrs: Record<string,string> = Object.create(null);
  const re = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
  for (const m of raw.matchAll(re)) {
    const k = m[1].toLowerCase();
    if (!(k in attrs)) attrs[k] = entities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

// Conservative tokenizer: never evaluates page content or loads script/assets.
// Comments, inert templates and raw-text elements are excluded from active matches.
export function inspectHtml(html: string): Snapshot {
  const scripts: Element[] = [], controls: Element[] = [];
  const open: Element[] = [];
  let baseHref: string|undefined; let metaRefresh = false; let inertDepth = 0;
  const tokens = /<!--[\s\S]*?(?:-->|$)|<![^>]*>|<\/?[a-z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>|[^<]+|</gi;
  let m: RegExpExecArray | null;
  while ((m=tokens.exec(html))) {
    const token=m[0];
    if (!token.startsWith("<") || token === "<") {
      if (!inertDepth) for (const e of open) if (e.text.length<240) e.text += entities(token.slice(0,240));
      continue;
    }
    const tagMatch = /^<(\/?)([\w:-]+)/i.exec(token);
    if (!tagMatch) continue;
    const end=Boolean(tagMatch[1]), tag=tagMatch[2].toLowerCase();
    if (tag==="template" || tag==="noscript") { inertDepth=Math.max(0,inertDepth+(end?-1:1)); continue; }
    if (end) {
      for(let i=open.length-1;i>=0;i--) if(open[i].tag===tag){open.splice(i);break;}
      continue;
    }
    const attrs=attrsFrom(token.slice(tagMatch[0].length,-1));
    if (["script","style","textarea","title","xmp","iframe","noembed","noframes"].includes(tag)) {
      const close=new RegExp("</"+tag+"\\s*>","ig");close.lastIndex=tokens.lastIndex;
      const c=close.exec(html);const raw=html.slice(tokens.lastIndex,c?.index??html.length);
      tokens.lastIndex=c?close.lastIndex:html.length;
      if(!inertDepth && tag==="script" && (!attrs.type || /^(?:module|text\/javascript|application\/javascript|text\/ecmascript|application\/ecmascript)$/i.test(attrs.type.trim()))) scripts.push({tag,attrs,text:raw});
      continue;
    }
    if (inertDepth) continue;
    if(tag==="base" && baseHref===undefined && attrs.href) baseHref=attrs.href;
    if(tag==="meta" && attrs["http-equiv"]?.toLowerCase()==="refresh") metaRefresh=true;
    if(tag==="a" || tag==="button" || attrs.role==="button" || (tag==="input" && attrs.type?.toLowerCase()==="submit")) {
      if(controls.length>=600) continue;
      const e={tag,attrs,text:attrs.value??""}; controls.push(e);
      if(tag!=="input") { if(open.length>=20) open.shift(); open.push(e); }
    }
  }
  return {scripts,controls,baseHref,metaRefresh};
}

function absolute(raw: string|undefined, base: string) {
  if(!raw) return null;
  try { const u=new URL(raw,base); return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u:null; } catch { return null; }
}
const CHECKOUTS=["pay.hotmart.com","go.hotmart.com","payment.hotmart.com","pay.kiwify.com.br","kiwify.app","pay.cakto.com.br","pay.kirvano.com","mercadopago.com.br","mpago.la"];
function checkout(u: URL|null) {
  return Boolean(u && (CHECKOUTS.some(h=>u.hostname===h||u.hostname.endsWith("."+h)) || (u.hostname==="hotmart.com"&&u.pathname.startsWith("/product"))));
}
const displayUrl=(u:URL)=>clean(u.origin+u.pathname);
function scriptSimulation(links: string[], finalUrl: string) {
  const elements=links.map(href=>({ href, getAttribute(){return this.href;},setAttribute(_name:string,value:string){this.href=value;} }));
  const url=new URL(finalUrl);
  // Only our trusted, exact first-party script runs against synthetic anchors and empty storage.
  runInNewContext(UTM_SCRIPT, {
    URL,URLSearchParams,window:{location:{search:url.search,origin:url.origin,pathname:url.pathname}},
    localStorage:{getItem:()=>null,setItem:()=>{}},
    document:{readyState:"complete",querySelectorAll:()=>elements,addEventListener:()=>{}},
  },{timeout:150});
  return elements.map(e=>e.href);
}

export function diagnosePage(input:{html:string; finalUrl:string; redirects:string[]; pixel:PixelSettings; origins:string[]}): DiagnosticResult {
  const {html,finalUrl,redirects,pixel,origins}=input;
  const final=new URL(finalUrl), snap=inspectHtml(html);
  const base=absolute(snap.baseHref,finalUrl)?.href??finalUrl;
  const findings:Finding[]=[];
  const add=(id:string,title:string,status:Finding["status"],detail:string,examples?:string[])=>findings.push({id,title,status,detail,...(examples?.length?{examples}: {})});
  const sourceUrls=snap.scripts.flatMap(s=>{const u=absolute(s.attrs.src,base);return u?[u]:[];});
  const owns=(u:URL,path:string)=>origins.includes(u.origin)&&u.pathname===path;
  const utm=sourceUrls.filter(u=>owns(u,"/api/utm-script.js"));
  const otherUtm=sourceUrls.filter(u=>u.pathname==="/api/utm-script.js"&&!owns(u,"/api/utm-script.js"));
  add("utm","Script de UTMs V3",utm.length===1&&!otherUtm.length?"pass":utm.length>1||otherUtm.length?"warning":"unknown",
    utm.length===1&&!otherUtm.length?"Uma referência ao script RRBFY encontrada no HTML.":utm.length>1?"O script RRBFY aparece mais de uma vez.":otherUtm.length?"Script com origem diferente do RRBFY atual.":"Não encontrado no HTML inicial; pode ser inserido após a execução do JavaScript.");
  const links=snap.controls.filter(e=>e.tag==="a"&&checkout(absolute(e.attrs.href,base))).map(e=>({raw:e.attrs.href,url:absolute(e.attrs.href,base)!}));
  const unique=[...new Map(links.map(e=>[e.raw,e])).values()];
  const markersPresent=Object.entries(MARKERS).every(([k,v])=>final.searchParams.get(k)===v);
  let utms=0,sck=0,preserved=0;
  const examples=unique.slice(0,12).map(e=>displayUrl(e.url));
  if(unique.length&&utm.length===1&&!otherUtm.length&&markersPresent) {
    const decorated=scriptSimulation(unique.map(e=>e.raw),finalUrl);
    for(let i=0;i<unique.length;i++){
      const before=unique[i].url,after=absolute(decorated[i],base); if(!after||after.origin!==before.origin||after.pathname!==before.pathname)continue;
      if(Object.entries(MARKERS).every(([k,v])=>after.searchParams.get(k)===v))utms++;
      const expected=Object.values(MARKERS).join("|");
      if(after.searchParams.get("sck")===expected&&after.searchParams.get("xcod")===expected)sck++;
      if(["off","src","coupon","bid","checkoutMode"].every(k=>!before.searchParams.has(k)||after.searchParams.get(k)===before.searchParams.get(k)))preserved++;
    }
    add("links","UTMs nos links de checkout",utms===unique.length?"pass":"warning",utms+" de "+unique.length+" links identificados receberam todos os parâmetros na simulação.",examples);
    add("sck","SCK / XCOD e oferta",sck===unique.length&&preserved===unique.length?"pass":"warning",sck+" de "+unique.length+" links receberam SCK/XCOD de teste; "+preserved+" preservaram os parâmetros de oferta já presentes.");
  } else {
    const reason=!unique.length?"Nenhum link de checkout estático identificado; verifique os botões dinâmicos.":!markersPresent?"A URL final não conservou todos os parâmetros de teste.":"A simulação exige exatamente uma referência ao script RRBFY.";
    add("links","UTMs nos links de checkout","unknown",reason,examples);
    add("sck","SCK / XCOD e oferta","unknown","Não foi possível simular a propagação com segurança.");
  }
  const rrPixels=sourceUrls.filter(u=>owns(u,"/api/pixel.js"));
  const selected=rrPixels.filter(u=>u.searchParams.get("id")===pixel.id);
  const incorrect=sourceUrls.filter(u=>u.pathname==="/api/pixel.js"&&(!owns(u,"/api/pixel.js")||u.searchParams.get("id")!==pixel.id));
  const pixelActive=pixel.status==="active";
  add("pixel","Pixel RRBFY",!pixelActive?"warning":selected.length===1&&!incorrect.length?"pass":selected.length>1||incorrect.length?"warning":"unknown",
    !pixelActive?"O Pixel selecionado está inativo.":selected.length>1?"A referência ao Pixel selecionado está duplicada.":incorrect.length?"Há referência a outro Pixel ou origem RRBFY.":selected.length===1?(pixel.delivery_method==="server"?"A referência ao script coletor RRBFY (modo somente servidor) foi encontrada.":"A referência que corresponde ao Pixel selecionado foi encontrada."):"Não encontrado no HTML inicial; um script dinâmico pode instalá-lo.");
  // Check that non-checkout external links are NOT decorated with UTMs/sck/xcod
  const nonCheckoutExternal = snap.controls
    .filter(e=>e.tag==="a")
    .map(e=>({raw:e.attrs.href,url:absolute(e.attrs.href,base)}))
    .filter(e=>e.url && !checkout(e.url) && e.url.origin !== final.origin)
    .slice(0,10);
  if (nonCheckoutExternal.length && utm.length===1 && !otherUtm.length && markersPresent) {
    const simulatedExt = scriptSimulation(nonCheckoutExternal.map(e=>e.raw), finalUrl);
    const leaked = nonCheckoutExternal.filter((e,i)=>{
      const after=absolute(simulatedExt[i],base);
      return Boolean(after && (after.searchParams.has("utm_source")||after.searchParams.has("sck")||after.searchParams.has("xcod")));
    });
    if (leaked.length) {
      add("external-isolation","Isolamento de links externos","warning",leaked.length+" link(s) externo(s) fora do checkout receberam UTMs.",leaked.map(e=>displayUrl(e.url!)));
    }
  }
  // Detect JS-driven checkout redirects (e.g., downsell modal calling location.assign/href)
  const jsRedirectScripts = snap.scripts.filter(s => !s.attrs.src && /(?:location\.assign|location\.href\s*=|window\.open\s*\()/i.test(s.text) && /(?:pay\.hotmart\.com|pay\.kiwify\.com\.br|pay\.cakto\.com\.br|pay\.kirvano\.com|EXIT_CHECKOUT_URL)/i.test(s.text));
  if (jsRedirectScripts.length) {
    const usesHelper = jsRedirectScripts.some(s => /RRBFY\.(?:decorateUrl|openCheckout)/i.test(s.text));
    const setsXcod = jsRedirectScripts.some(s => /searchParams\.set\s*\(\s*['"]xcod['"]/i.test(s.text));
    add("js-redirect","Redirecionamento JavaScript (Downsell / Botões)",usesHelper?"pass":"warning",
      usesHelper
        ?"Redirecionamento JS usa a API oficial window.RRBFY para preservar UTMs, SCK e XCOD."
        :setsXcod
          ?"Redirecionamento JS para checkout detectado; recomenda-se usar window.RRBFY.decorateUrl(url) para herdar atribuição last-touch salva."
          :"Redirecionamento JS para checkout detectado sem window.RRBFY.decorateUrl/xcod. Em visitas sem UTM na URL atual (ex.: retorno direto ou navegação SPA), parâmetros salvos podem se perder no downsell.");
  }
  const thirdParty=sourceUrls.filter(u=>/^(?:connect\.facebook\.net|analytics\.tiktok\.com|www\.googletagmanager\.com|www\.google-analytics\.com)$/i.test(u.hostname));
  const inline=snap.scripts.filter(s=>!s.attrs.src&&/\b(?:fbq\s*\(\s*['"]init['"]|ttq\.(?:load|page)\s*\(|gtag\s*\(\s*['"]config['"])/i.test(s.text));
  const utmify=sourceUrls.filter(u=>/(^|\.)utmify\.com\.br$/i.test(u.hostname));
  const hasOther=thirdParty.length+inline.length+utmify.length>0;
  add("other","Outras tags e pixels",hasOther?"warning":"unknown",hasOther?"Possíveis tags de terceiros detectadas. Confira se enviam eventos duplicados.":"Nenhuma tag externa reconhecida no HTML inicial; isso não exclui tags carregadas dinamicamente.",[...new Set([...thirdParty,...utmify].map(u=>u.hostname))]);
  const rules=String(pixel.ic_button_text??"QUERO APROVEITAR").toLowerCase().split(/[|\n]+/).map(t=>t.trim()).filter(Boolean);
  const ruleType=pixel.ic_rule_type??"contains_text";
  const matches=snap.controls.filter(e=>{
    const href=absolute(e.attrs.href,base);const str=(href?.href??"").toLowerCase(),label=clean(e.text).toLowerCase();
    return checkout(href)||(ruleType==="url_contains"?rules.some(t=>str.includes(t)):rules.some(t=>label.includes(t))||(e.attrs.class??"").split(/\s+/).some(c=>c==="checkout"||c==="exit-buy"));
  });
  const icReady=pixelActive&&pixel.ic_enabled!==false&&ruleType!=="s2s";
  add("ic","Regra de InitiateCheckout",!icReady?"warning":matches.length&&selected.length===1?"pass":"unknown",
    !icReady?"O disparo por botão não está habilitado para este Pixel.":matches.length?matches.length+" elemento(s) estático(s) compatíveis com a regra; nenhum clique executado.":"Nenhum botão compatível no HTML inicial; componentes dinâmicos podem não aparecer.",
    matches.slice(0,12).map(e=>clean(e.text)||displayUrl(absolute(e.attrs.href,base)??final)));
  add("redirect","Redirecionamentos",!markersPresent?"warning":snap.metaRefresh?"warning":"pass",
    !markersPresent?"A URL final perdeu ou alterou parâmetros de teste.":snap.metaRefresh?"Meta refresh detectado; não executado neste diagnóstico.":redirects.length?redirects.length+" redirecionamento(s) HTTP, preservando UTMs.":"Nenhum redirecionamento HTTP; parâmetros preservados.",
    redirects.map(s=>clean(s)));
  add("runtime","Execução do Pixel / CAPI","unknown","Nenhum PageView, InitiateCheckout ou Purchase foi enviado. A execução real e tags dinâmicas exigem teste separado.");
  return {page:displayUrl(final),checkedAt:new Date().toISOString(),findings,mode:"html-simulation"};
}

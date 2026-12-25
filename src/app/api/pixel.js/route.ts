import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { buildWebTestScript, parseWebTest, sendWebTest, validMode, validTestConfig, TEST_CONFIG_ID, TEST_ORIGIN, TEST_PIXEL_ID } from "@/lib/meta/web-event-test";

const pilotHeaders = {
  "Access-Control-Allow-Origin": TEST_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
  "Vary": "Origin",
};
function pilotReply(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {status, headers: pilotHeaders});
}
// Fetch the same required columns used by the authenticated CAPI diagnostic.
async function getPilotPixel() {
  const admin = createAdminClient();
  const {data: core, error} = await admin.from("pixels_config")
    .select("id,pixel_id,platform,status,delivery_method,access_token,test_event_code")
    .eq("id", TEST_CONFIG_ID).maybeSingle();
  if (error) {
    console.warn("[rrbfy web test config] database_query_failed", error.code);
    return {data:null, reason:"database_query_failed"};
  }
  if (!core) return {data:null,reason:"config_not_found"};
  const normalized = {...core, pixel_id:String(core.pixel_id ?? "").trim(), delivery_method:String(core.delivery_method ?? "").trim(), test_event_code:String(core.test_event_code ?? "").trim()};
  if (normalized.platform !== "meta") return {data:null,reason:"wrong_platform"};
  if (normalized.status !== "active") return {data:null,reason:"inactive_pixel"};
  if (normalized.pixel_id !== TEST_PIXEL_ID) return {data:null,reason:"pixel_id_mismatch"};
  if (!validMode(normalized.delivery_method)) return {data:null,reason:"invalid_delivery_mode"};
  if (!validTestConfig(normalized)) return {data:null,reason:"test_code_missing_or_invalid"};
  if (normalized.delivery_method !== "browser" && !String(normalized.access_token ?? "").trim()) return {data:null,reason:"token_missing"};
  // Keep optional rules separate: an older schema must not mask a valid test Pixel.
  const rules = await admin.from("pixels_config")
    .select("ic_enabled,ic_rule_type,ic_button_text").eq("id",TEST_CONFIG_ID).maybeSingle();
  if (rules.error) {
    if (rules.error.code === "42703" || rules.error.code === "PGRST204") {
      // Only this isolated, explicitly opted-in neutral test page; never apply to sales pages.
      console.warn("[rrbfy web test config] legacy_rules_schema; diagnostic click only");
      return {data:{...normalized,ic_enabled:true,ic_rule_type:"contains_text",ic_button_text:"Testar clique"},reason:"legacy_rules_schema"};
    }
    console.warn("[rrbfy web test config] rules_query_failed",rules.error.code);
    return {data:null,reason:"rules_query_failed"};
  }
  if (!rules.data) return {data:null,reason:"rules_not_found"};
  return {data:{...normalized,...rules.data},reason:"ok"};
}
function unavailableScript(reason: string) {
  console.warn("[rrbfy web test config]", reason);
  return new NextResponse("/* RRBFY piloto: "+reason+" */\nconsole.warn('[RRBFY test] configuração indisponível: "+reason+"');", {
    headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store"}
  });
}
export function OPTIONS(request: Request) {
  if (request.headers.get("origin") !== TEST_ORIGIN || new URL(request.url).searchParams.get("id") !== TEST_CONFIG_ID) {
    return new NextResponse(null, {status:403});
  }
  return new NextResponse(null, {status:204, headers:pilotHeaders});
}
export async function POST(request: Request) {
  // Dedicated test dataset only; no new public production-event ingress.
  if (request.headers.get("origin") !== TEST_ORIGIN || new URL(request.url).searchParams.get("id") !== TEST_CONFIG_ID) {
    return pilotReply({status:"forbidden"},403);
  }
  if (!isAdminConfigured) return pilotReply({status:"unavailable"},503);
  if (!request.headers.get("content-type")?.includes("application/json")) return pilotReply({status:"invalid_request"},415);
  const raw = await request.text().catch(()=>"");
  if (raw.length > 2048) return pilotReply({status:"invalid_request"},413);
  let data: unknown;
  try {data=JSON.parse(raw);} catch {return pilotReply({status:"invalid_request"},400);}
  const event = parseWebTest(data);
  if (!event) return pilotReply({status:"invalid_request"},400);
  const {data: px, reason} = await getPilotPixel();
  if (!px || !validTestConfig(px) || px.delivery_method === "browser" || !px.access_token) return pilotReply({status:"invalid_configuration",reason:!px?reason:"server_disabled"},409);
  if (event.eventName === "InitiateCheckout" && (!px.ic_enabled || px.ic_rule_type !== "contains_text" ||
      !String(px.ic_button_text ?? "").toLowerCase().split(/[|\n]+/).some(t=>t.trim() && "testar clique".includes(t.trim())))) return pilotReply({status:"disabled"},409);
  // Vercel's platform-provided client address; never consume IP or UA from payload.
  const ip = (request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const result = await sendWebTest({...event, token:String(px.access_token), code:String(px.test_event_code).trim(), userAgent:request.headers.get("user-agent") ?? "",ip});
  console.info("[rrbfy web test]",event.eventName,result); // technical status only, no IP, UA, token, or payload.
  return pilotReply(result);
}


/**
 * Serves the generated Pixel script (<script src=".../api/pixel.js?id=..."></script>)
 * for the user's sales page. Injects Meta fbevents.js, tracks PageView, and
 * listens for InitiateCheckout button clicks based on configured rules.
 * Never exposes CAPI access_token.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const configId = url.searchParams.get("id")?.trim() ?? "";

  if (!configId || !isAdminConfigured) {
    return new NextResponse("/* rrbfy pixel: missing id */", {
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    });
  }

  // Pilot is deliberately isolated; existing sales-page behavior is untouched.
  if (configId === TEST_CONFIG_ID) {
    const {data: pilot, reason} = await getPilotPixel();
    if (!pilot || !validTestConfig(pilot) || !validMode(pilot.delivery_method)) {
      return unavailableScript(reason);
    }
    const texts = String(pilot.ic_button_text ?? "").split(/[|\n]+/).map(s=>s.trim().toLowerCase()).filter(Boolean);
    const script = buildWebTestScript(pilot.delivery_method,Boolean(pilot.ic_enabled),String(pilot.ic_rule_type),texts,url.origin+"/api/pixel.js?id="+TEST_CONFIG_ID);
    return new NextResponse(script,{headers:{"Content-Type":"application/javascript; charset=utf-8","Cache-Control":"no-store"}});
  }

  const admin = createAdminClient();
  const { data: initialPx, error: pxErr } = await admin
    .from("pixels_config")
    .select(
      "pixel_id,status,delivery_method,ic_enabled,ic_rule_type,ic_button_text,lead_enabled,atc_enabled",
    )
    .eq("id", configId)
    .maybeSingle();

  let px = initialPx;

  if (pxErr) {
    const fallback = await admin
      .from("pixels_config")
      .select("pixel_id,status")
      .eq("id", configId)
      .maybeSingle();
    if (fallback.data) {
      px = {
        ...fallback.data,
        delivery_method: "both",
        ic_enabled: true,
        ic_rule_type: "contains_text",
        ic_button_text: "QUERO APROVEITAR",
        lead_enabled: false,
        atc_enabled: false,
      };
    }
  }

  if (!px || px.status !== "active" || !px.pixel_id) {
    return new NextResponse("/* rrbfy pixel: inactive or not found */", {
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    });
  }

  if (px.delivery_method === "server") {
    return new NextResponse("/* rrbfy pixel: server-only CAPI mode */", {
      headers: { "Content-Type": "application/javascript; charset=utf-8" },
    });
  }

  const pixelIds = px.pixel_id
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean);
  const icEnabled = Boolean(px.ic_enabled ?? true);
  const icRuleType = String(px.ic_rule_type ?? "contains_text");
  const icTexts = String(px.ic_button_text ?? "QUERO APROVEITAR")
    .split(/[|\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const js = `(function(){
  try{
    var PIDS=${JSON.stringify(pixelIds)};
    var IC_ENABLED=${JSON.stringify(icEnabled)};
    var IC_RULE_TYPE=${JSON.stringify(icRuleType)};
    var IC_TEXTS=${JSON.stringify(icTexts)};
    var CHECKOUT_RE=/pay\\.hotmart\\.com|go\\.hotmart\\.com|payment\\.hotmart\\.com|hotmart\\.com\\/product|pay\\.kiwify\\.com\\.br|kiwify\\.app|pay\\.cakto\\.com\\.br|pay\\.kirvano\\.com|mercadopago\\.com\\.br|mpago\\.la/i;
    if(!window.fbq){
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
      n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
      document,'script','https://connect.facebook.net/en_US/fbevents.js');
    }
    PIDS.forEach(function(id){ window.fbq('init', id); });
    window.fbq('track', 'PageView');

    if(IC_ENABLED && IC_RULE_TYPE!=='s2s'){
      var icFired=false;
      document.addEventListener('click', function(ev){
        if(icFired)return;
        var el=ev.target && ev.target.closest ? ev.target.closest('a,button,[role="button"],input[type="submit"]') : null;
        var anc=ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
        if(!el && !anc)return;
        var href=((anc && anc.href)||(el && el.getAttribute && el.getAttribute('href'))||'').toLowerCase();
        var txt=((el && (el.innerText||el.value||el.textContent))||'').toLowerCase();
        var isCheckoutClass=Boolean(el && el.classList && (el.classList.contains('checkout')||el.classList.contains('exit-buy')));
        var matched=false;
        if(IC_RULE_TYPE==='url_contains'){
          matched=(IC_TEXTS.length>0 && IC_TEXTS.some(function(t){ return href.indexOf(t)!==-1; })) || CHECKOUT_RE.test(href);
        }else{
          matched=(IC_TEXTS.length>0 && IC_TEXTS.some(function(t){ return txt.indexOf(t)!==-1; })) || CHECKOUT_RE.test(href) || isCheckoutClass;
        }
        if(matched){
          icFired=true;
          window.fbq('track', 'InitiateCheckout');
        }
      }, true);
    }
  }catch(e){}
})();`;

  return new NextResponse(js, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}


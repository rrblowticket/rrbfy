import { isIP } from "node:net";

export const TEST_CONFIG_ID = "8acd0199-f4eb-46a2-91f9-1457c9de19bb";
export const TEST_PIXEL_ID = "1074323015695100";
export const TEST_ORIGIN = "https://rrbfy-teste-pixel2.vercel.app";
export const TEST_URL = TEST_ORIGIN + "/?rrbfy_capi_test=1";
export type DeliveryMode = "browser" | "server" | "both";
export type WebTestEvent = "PageView" | "InitiateCheckout";

export function validMode(value: unknown): value is DeliveryMode {
  return value === "browser" || value === "server" || value === "both";
}
export function validTestConfig(row: Record<string, unknown> | null): boolean {
  return !!row && row.platform === "meta" && row.status === "active" &&
    row.pixel_id === TEST_PIXEL_ID && validMode(row.delivery_method) &&
    typeof row.test_event_code === "string" && /^TEST[A-Z0-9]{1,64}$/i.test(row.test_event_code.trim());
}
export function parseWebTest(body: unknown): {eventName: WebTestEvent; eventId: string} | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (b.sourceUrl !== TEST_URL || (b.eventName !== "PageView" && b.eventName !== "InitiateCheckout") ||
      typeof b.eventId !== "string" || !/^rrbfy_web_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.eventId)) return null;
  return {eventName:b.eventName, eventId:b.eventId};
}

type SendInput = { eventName: WebTestEvent; eventId: string; token: string; code: string; userAgent: string; ip: string };
export async function sendWebTest(input: SendInput, transport: typeof fetch = fetch) {
  if (!parseWebTest({...input, sourceUrl: TEST_URL}) || !input.token.trim() ||
      !/^TEST[A-Z0-9]{1,64}$/i.test(input.code) || !input.userAgent.trim() || !isIP(input.ip)) {
    return {status:"invalid_configuration", eventId:input.eventId};
  }
  const payload = {
    test_event_code: input.code,
    data: [{
      event_name: input.eventName,
      event_time: Math.floor(Date.now()/1000),
      event_id: input.eventId,
      action_source:"website",
      event_source_url:TEST_URL,
      user_data: {client_user_agent:input.userAgent.slice(0,512), client_ip_address:input.ip}
    }]
  };
  try {
    const r = await transport("https://graph.facebook.com/v21.0/" + TEST_PIXEL_ID + "/events", {
      method:"POST", headers:{"Authorization":"Bearer "+input.token,"Content-Type":"application/json"},
      body:JSON.stringify(payload), cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000)
    });
    const v = await r.json().catch(()=>null);
    const received = typeof v?.events_received === "number" ? v.events_received : undefined;
    return {status:r.ok && !v?.error && received === 1 ? "accepted" : "not_confirmed",
      eventId:input.eventId,httpStatus:r.status,eventsReceived:received,
      metaCode:typeof v?.error?.code === "number" ? v.error.code : undefined};
  } catch { return {status:"unavailable",eventId:input.eventId}; }
}

/** Isolated pilot: explicit opt-in on the neutral test page only.
 * No data from other pages and no production Purchase. */
export function buildWebTestScript(mode: DeliveryMode, icEnabled: boolean, icRuleType: string, icTexts: string[], endpoint: string) {
  return `(function(){
    if(location.href!==${JSON.stringify(TEST_URL)}){
      if(location.origin===${JSON.stringify(TEST_ORIGIN)})console.info('[RRBFY test] use a URL de teste completa: '+${JSON.stringify(TEST_URL)});
      return;
    }
    if(window.__rrbfyWebTestStarted)return;
    if(!window.crypto || typeof window.crypto.randomUUID!=='function')return;
    window.__rrbfyWebTestStarted=true;
    var mode=${JSON.stringify(mode)}, pid=${JSON.stringify(TEST_PIXEL_ID)}, endpoint=${JSON.stringify(endpoint)};
    var texts=${JSON.stringify(icTexts)}, ic=${JSON.stringify(icEnabled && icRuleType==="contains_text")};
    var browser=mode!=='server', server=mode!=='browser';
    if(browser){
      if(!window.fbq){
        !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
        n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
        document,'script','https://connect.facebook.net/en_US/fbevents.js');
      }
      window.fbq('init',pid);
    }
    function emit(name){
      var id='rrbfy_web_'+window.crypto.randomUUID();
      if(browser)window.fbq('trackSingle',pid,name,{},{eventID:id});
      if(server)fetch(endpoint,{
        method:'POST',mode:'cors',credentials:'omit',keepalive:true,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({sourceUrl:location.href,eventName:name,eventId:id})
      }).then(function(r){return r.json()}).then(function(r){
        console.info('[RRBFY test]',name,id,r.status,r.httpStatus,r.eventsReceived,r.reason||'');
      }).catch(function(){console.warn('[RRBFY test] CAPI response unavailable',name,id);});
    }
    emit('PageView');
    var fired=false;
    if(ic)document.addEventListener('click',function(e){
      if(fired || !e.isTrusted)return;
      var el=e.target && e.target.closest && e.target.closest('button,a,[role="button"],input[type="submit"]');
      if(!el)return;
      var txt=String(el.innerText||el.value||el.textContent||'').trim().toLowerCase();
      if(txt!=='testar clique' || !texts.some(function(t){return txt.indexOf(t)!==-1;}))return;
      fired=true; emit('InitiateCheckout');
    },true);
  })();`;
}

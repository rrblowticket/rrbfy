import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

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

  const admin = createAdminClient();
  const { data: initialPx, error: pxErr } = await admin
    .from("pixels_config")
    .select("pixel_id,status,ic_enabled,ic_rule_type,ic_button_text,lead_enabled,atc_enabled")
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

  const pixelIds = px.pixel_id
    .split(",")
    .map((s: string) => s.trim())
    .filter(Boolean);
  const icEnabled = Boolean(px.ic_enabled ?? true);
  const icTexts = String(px.ic_button_text ?? "QUERO APROVEITAR")
    .split(/[|\n]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const js = `(function(){
  try{
    var PIDS=${JSON.stringify(pixelIds)};
    var IC_ENABLED=${JSON.stringify(icEnabled)};
    var IC_TEXTS=${JSON.stringify(icTexts)};
    if(!window.fbq){
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
      n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
      document,'script','https://connect.facebook.net/en_US/fbevents.js');
    }
    PIDS.forEach(function(id){ window.fbq('init', id); });
    window.fbq('track', 'PageView');

    if(IC_ENABLED && IC_TEXTS.length){
      var icFired=false;
      document.addEventListener('click', function(ev){
        if(icFired)return;
        var el=ev.target && ev.target.closest ? ev.target.closest('a,button,[role="button"],input[type="submit"]') : null;
        if(!el)return;
        var txt=(el.innerText||el.value||el.textContent||'').toLowerCase();
        var matched=IC_TEXTS.some(function(t){ return txt.indexOf(t)!==-1; });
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

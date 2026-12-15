import { NextResponse } from "next/server";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";

const ALLOWED_STAGES = new Set([
  "page_open",
  "scroll_50",
  "offer_view",
  "plans_view",
  "cta_click",
]);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function sanitizeText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().slice(0, maxLen);
  return cleaned || null;
}

function stripUrlPii(rawUrl: unknown): string | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return null;
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`.slice(0, 250);
  } catch {
    return null;
  }
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export function GET(request: Request) {
  const url = new URL(request.url);
  const pid = (url.searchParams.get("pid") ?? "").trim().replace(/[^a-zA-Z0-9_-]/g, "");
  const pageVersion = (url.searchParams.get("ver") ?? "v1")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "");
  const collector = `${url.origin}/api/diagnostico/telemetry`;

  const script = `/* RRBFY Telemetria Opcional de Página v1 (sem PII, somente com consentimento) */
(function(){
  try {
    if (!${JSON.stringify(pid)}) return;
    if (window.RRBFY_TELEMETRY_CONSENT === false) return;
    if (navigator && navigator.doNotTrack === "1" && window.RRBFY_TELEMETRY_CONSENT !== true) return;
    var endpoint = ${JSON.stringify(collector)};
    var pid = ${JSON.stringify(pid)};
    var ver = ${JSON.stringify(pageVersion)};
    var keyName = "rrbfy_diag_sess_" + pid.slice(0, 8);
    var sk = "";
    try {
      sk = sessionStorage.getItem(keyName) || "";
      if (!sk) {
        sk = (crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, "").slice(0, 24) : ("s" + Math.random().toString(36).slice(2, 14));
        sessionStorage.setItem(keyName, sk);
      }
    } catch (_) {
      sk = "s" + Math.random().toString(36).slice(2, 14);
    }
    var params = new URLSearchParams(window.location.search || "");
    var sent = {};
    function emit(stage, planSlot) {
      var dedup = stage + ":" + (planSlot || "");
      if (sent[dedup]) return;
      sent[dedup] = true;
      var payload = JSON.stringify({
        pid: pid,
        sessionKey: sk,
        stage: stage,
        planSlot: planSlot || null,
        pageUrl: window.location.origin + window.location.pathname,
        pageVersion: ver,
        utmCampaign: params.get("utm_campaign"),
        utmMedium: params.get("utm_medium"),
        utmContent: params.get("utm_content"),
        utmTerm: params.get("utm_term")
      });
      if (navigator && navigator.sendBeacon) {
        try {
          var blob = new Blob([payload], { type: "application/json" });
          if (navigator.sendBeacon(endpoint, blob)) return;
        } catch (_) {}
      }
      if (window.fetch) {
        fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }).catch(function(){});
      }
    }
    emit("page_open", null);
    function checkScroll() {
      var doc = document.documentElement;
      var body = document.body;
      var top = window.pageYOffset || (doc && doc.scrollTop) || 0;
      var total = Math.max((doc && doc.scrollHeight) || 0, (body && body.scrollHeight) || 0) - window.innerHeight;
      if (total > 100 && (top / total) >= 0.45) emit("scroll_50", null);
      var offerEl = document.querySelector("[data-rrbfy-stage='offer_view'], #oferta, .oferta");
      if (offerEl && offerEl.getBoundingClientRect().top <= window.innerHeight * 0.85) emit("offer_view", null);
      var plansEl = document.querySelector("[data-rrbfy-stage='plans_view'], #planos, .planos");
      if (plansEl && plansEl.getBoundingClientRect().top <= window.innerHeight * 0.85) emit("plans_view", null);
    }
    window.addEventListener("scroll", checkScroll, { passive: true });
    setTimeout(checkScroll, 800);
    document.addEventListener("click", function(ev) {
      var target = ev.target && ev.target.closest ? ev.target.closest("a, button, [data-rrbfy-plan]") : null;
      if (!target) return;
      var planAttr = target.getAttribute("data-rrbfy-plan");
      var href = target.getAttribute("href") || "";
      if (planAttr || /hotmart|kiwify|cakto|kirvano|checkout/i.test(href)) {
        emit("cta_click", planAttr || "checkout");
      }
    }, true);
  } catch (_) {}
})();`;

  return new NextResponse(script, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

export async function POST(request: Request) {
  if (!isAdminConfigured) {
    return NextResponse.json({ ok: true, ignored: true }, { status: 202, headers: CORS_HEADERS });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400, headers: CORS_HEADERS });
  }

  const pid = sanitizeText(body.pid, 64);
  const sessionKey = sanitizeText(body.sessionKey, 64);
  const stage = sanitizeText(body.stage, 32);

  if (!pid || !sessionKey || !stage || !ALLOWED_STAGES.has(stage)) {
    return NextResponse.json({ ok: false, error: "Parâmetros inválidos" }, { status: 400, headers: CORS_HEADERS });
  }

  try {
    const admin = createAdminClient();
    const { data: pixelCfg, error: pxErr } = await admin
      .from("pixels_config")
      .select("id,user_id,dashboard_id")
      .eq("id", pid)
      .maybeSingle();

    if (pxErr || !pixelCfg) {
      return NextResponse.json({ ok: true, ignored: true }, { status: 202, headers: CORS_HEADERS });
    }

    const row: Record<string, unknown> = {
      user_id: pixelCfg.user_id,
      dashboard_id: pixelCfg.dashboard_id ?? null,
      pixel_config_id: pixelCfg.id,
      session_key: sessionKey,
      page_url: stripUrlPii(body.pageUrl),
      page_version: sanitizeText(body.pageVersion, 32),
      utm_campaign: sanitizeText(body.utmCampaign, 160),
      utm_medium: sanitizeText(body.utmMedium, 160),
      utm_content: sanitizeText(body.utmContent, 160),
      utm_term: sanitizeText(body.utmTerm, 160),
      stage,
      plan_slot: sanitizeText(body.planSlot, 64),
    };

    const { error: insErr } = await admin.from("page_telemetry_events").insert(row);
    // Ignore duplicate (23505) or migration-pending table missing (42P01) cleanly
    if (insErr && insErr.code !== "23505" && insErr.code !== "42P01") {
      return NextResponse.json({ ok: false }, { status: 500, headers: CORS_HEADERS });
    }

    return NextResponse.json({ ok: true }, { status: 201, headers: CORS_HEADERS });
  } catch {
    return NextResponse.json({ ok: true, ignored: true }, { status: 202, headers: CORS_HEADERS });
  }
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { getTrackingSigningSecret } from "@/lib/tracking/install-signature";
import {
  SlidingWindowRateLimiter,
  checkDistributedRateLimit,
} from "@/lib/tracking/rate-limit";
import {
  createServerTestSession,
  endServerTestSession,
  isOpaqueTestSessionKey,
  resetFallbackTestSessions,
  resolveServerTestSession,
} from "@/lib/tracking/test-sessions";
import {
  buildUniversalPixelScript,
  resolvePixelDestinations,
} from "@/lib/tracking/universal-pixel";
import { validatePixelPayload } from "@/lib/tracking/pixel-validation";
import { UTM_SCRIPT } from "@/lib/tracking/utm-script-source";
import {
  buildPurchaseCapiPayload,
  resolvePurchaseEventTime,
} from "@/lib/webhooks/purchase-capi";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    keys: () => Array.from(map.keys()),
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeFakeDocument(initialCookie = "", links: string[] = []) {
  const anchors = links.map((href) => {
    let cur = href;
    return {
      getAttribute: (name: string) => (name === "href" ? cur : null),
      setAttribute: (name: string, val: string) => {
        if (name === "href") cur = val;
      },
      get href() {
        return cur;
      },
    };
  });
  let cookieJar = initialCookie;
  return {
    readyState: "complete",
    get cookie() {
      return cookieJar;
    },
    set cookie(val: string) {
      const pair = val.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq === -1) return;
      const name = pair.slice(0, eq).trim();
      const parts = cookieJar
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith(`${name}=`));
      parts.push(pair.trim());
      cookieJar = parts.join("; ");
    },
    documentElement: {},
    createElement: () => ({}),
    getElementsByTagName: () => [{ parentNode: { insertBefore: () => {} } }],
    querySelectorAll: (sel: string) => (sel === "a[href]" ? anchors : []),
    addEventListener: () => {},
    anchors,
  };
}

test("Correção 1: Sessão de teste opaca server-side tem binding estrito, expiração efetiva e encerramento explícito", async () => {
  resetFallbackTestSessions();
  const t0 = 1_700_000_000_000;
  const created = await createServerTestSession({
    userId: "user-1",
    dashboardId: "dash-1",
    pixelConfigId: "cfg-1",
    pixelId: "111222333444",
    targetOrigin: "https://loja.example.com",
    testEventCode: "TEST9988",
    ttlSec: 900,
    nowMs: t0,
  });

  assert.equal(isOpaqueTestSessionKey(created.opaqueKey), true);
  assert.equal(created.opaqueKey.includes("user-1"), false);
  assert.equal(created.opaqueKey.includes("TEST9988"), false);

  const ok = await resolveServerTestSession({
    opaqueKey: created.opaqueKey,
    expectedConfigId: "cfg-1",
    expectedOrigin: "https://loja.example.com",
    expectedUserId: "user-1",
    expectedDashboardId: "dash-1",
    nowMs: t0 + 10_000,
  });
  assert.equal(ok.status, "valid");

  // Config / origin / user / dashboard mismatch
  assert.equal(
    (
      await resolveServerTestSession({
        opaqueKey: created.opaqueKey,
        expectedConfigId: "cfg-other",
        expectedOrigin: "https://loja.example.com",
        nowMs: t0 + 10_000,
      })
    ).status,
    "mismatch",
  );
  assert.equal(
    (
      await resolveServerTestSession({
        opaqueKey: created.opaqueKey,
        expectedConfigId: "cfg-1",
        expectedOrigin: "https://evil.example.com",
        nowMs: t0 + 10_000,
      })
    ).status,
    "mismatch",
  );

  // Expiry after 15 min
  assert.equal(
    (
      await resolveServerTestSession({
        opaqueKey: created.opaqueKey,
        expectedConfigId: "cfg-1",
        expectedOrigin: "https://loja.example.com",
        nowMs: t0 + 901_000,
      })
    ).status,
    "expired",
  );

  // Explicit termination
  const ended = await endServerTestSession({
    sessionId: created.sessionId,
    userId: "user-1",
    dashboardId: "dash-1",
  });
  assert.equal(ended.ended, true);
  assert.equal(
    (
      await resolveServerTestSession({
        opaqueKey: created.opaqueKey,
        expectedConfigId: "cfg-1",
        expectedOrigin: "https://loja.example.com",
        nowMs: t0 + 20_000,
      })
    ).status,
    "ended",
  );
});

test("Correção 1: Script remove rrbfy_ts da URL antes do fbq('init'), limpa sessão expirada e não contamina outro pixel", async () => {
  const eventsOrder: string[] = [];
  const fetched: Array<{ eventName: string; testSession?: string }> = [];
  const sessionStorage = makeMemoryStorage();
  const localStorage = makeMemoryStorage();
  let currentHref =
    "https://minhaloja.vercel.app/oferta?rrbfy_ts=rrbfy_ts_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&rrbfy_ts_for=cfg-A";

  const fbq = (...args: unknown[]) => {
    eventsOrder.push(`fbq:${String(args[0])}:${String(args[1])}`);
  };
  const windowObj: Record<string, unknown> = {
    location: {
      get href() {
        return currentHref;
      },
      hostname: "minhaloja.vercel.app",
      pathname: "/oferta",
      search: "?rrbfy_ts=rrbfy_ts_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&rrbfy_ts_for=cfg-A",
      origin: "https://minhaloja.vercel.app",
      protocol: "https:",
    },
    history: {
      replaceState: (_s: unknown, _t: string, nextUrl: string) => {
        eventsOrder.push("replaceState");
        currentHref = `https://minhaloja.vercel.app${nextUrl}`;
        (windowObj.location as { search: string }).search = nextUrl.includes("?")
          ? `?${nextUrl.split("?")[1]}`
          : "";
      },
    },
    fbq,
    addEventListener: () => {},
    crypto: { randomUUID: () => "11111111-2222-4333-8444-555555555555" },
  };

  // Seed an expired session for cfg-B to verify it gets purged and NOT sent
  sessionStorage.setItem(
    "rrbfy_test_session_cfg-B",
    JSON.stringify({ key: "expired_key", exp: Date.now() - 5000, configId: "cfg-B" }),
  );

  const scriptA = buildUniversalPixelScript({
    configId: "cfg-A",
    pixelIds: ["1111111111"],
    mode: "both",
    endpoint: "https://preview.vercel.app/api/pixel.js?id=cfg-A",
    installToken: "tokA",
    capiEnabled: true,
    allowedDomains: ["minhaloja.vercel.app"],
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: ["comprar"],
    leadEnabled: false,
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: false,
    atcRuleType: "css_selector",
    atcRuleValue: "",
  });

  const scriptB = buildUniversalPixelScript({
    configId: "cfg-B",
    pixelIds: ["2222222222"],
    mode: "both",
    endpoint: "https://preview.vercel.app/api/pixel.js?id=cfg-B",
    installToken: "tokB",
    capiEnabled: true,
    allowedDomains: ["minhaloja.vercel.app"],
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: ["comprar"],
    leadEnabled: false,
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: false,
    atcRuleType: "css_selector",
    atcRuleValue: "",
  });

  const ctx = vm.createContext({
    window: windowObj,
    document: makeFakeDocument(),
    sessionStorage,
    localStorage,
    history: windowObj.history,
    URL,
    URLSearchParams,
    fetch: (_url: string, init?: { body?: string }) => {
      if (init?.body) fetched.push(JSON.parse(init.body));
      return Promise.resolve({
        json: () => Promise.resolve({ status: "accepted", sessionPixelId: "1111111111" }),
      });
    },
    console: { warn: () => {}, info: () => {} },
  });

  vm.runInContext(scriptA, ctx);
  assert.equal(eventsOrder[0], "replaceState");
  assert.equal(currentHref.includes("rrbfy_ts"), false);

  vm.runInContext(scriptB, ctx);
  await new Promise((r) => setTimeout(r, 20));
  const cfgAPv = fetched.find((e) => e.eventName === "PageView" && e.testSession);
  assert.ok(cfgAPv, "cfg-A deve enviar PageView com sessão de teste após resolução do servidor");
  const cfgBCalls = fetched.filter((e) => e.testSession === "expired_key");
  assert.equal(cfgBCalls.length, 0, "cfg-B não deve enviar sessão expirada");
  const cfgBProdCalls = fetched.filter((e) => !e.testSession);
  assert.equal(cfgBProdCalls.length, 0, "cfg-B não deve disparar produção durante sessão isolada de cfg-A");
});

test("Correção 2: Contexto unificado rrbfy_ctx_v3 compartilhado na mesma visita e isolado por configuração no banco", () => {
  const sessionStorage = makeMemoryStorage();
  const localStorage = makeMemoryStorage();
  let uuidCounter = 0;

  const makeCtx = () =>
    vm.createContext({
      window: {
        location: {
          href: "https://multi.vercel.app/?utm_source=FB&utm_campaign=Camp1",
          hostname: "multi.vercel.app",
          pathname: "/",
          search: "?utm_source=FB&utm_campaign=Camp1",
          origin: "https://multi.vercel.app",
          protocol: "https:",
        },
        addEventListener: () => {},
        crypto: {
          randomUUID: () => {
            uuidCounter += 1;
            const n = String(uuidCounter).padStart(8, "0");
            return `${n}-bbbb-4ccc-8ddd-111122223333`;
          },
        },
      },
      document: makeFakeDocument(),
      sessionStorage,
      localStorage,
      history: { pushState: () => {}, replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: () => Promise.resolve({ json: () => Promise.resolve({}) }),
      console: { warn: () => {}, info: () => {} },
    });

  const ctx = makeCtx();
  const build = (configId: string, pid: string) =>
    buildUniversalPixelScript({
      configId,
      pixelIds: [pid],
      mode: "server",
      endpoint: `https://preview.vercel.app/api/pixel.js?id=${configId}`,
      installToken: "t",
      capiEnabled: true,
      allowedDomains: ["multi.vercel.app"],
      icEnabled: true,
      icRuleType: "contains_text",
      icTexts: [],
      leadEnabled: false,
      leadRuleType: "form_submit",
      leadRuleValue: "",
      atcEnabled: false,
      atcRuleType: "css_selector",
      atcRuleValue: "",
    });

  vm.runInContext(build("cfg-one", "1111111111"), ctx);
  vm.runInContext(build("cfg-two", "2222222222"), ctx);

  const unifiedTok = sessionStorage.getItem("rrbfy_ctx_v3");
  assert.ok(unifiedTok && /^rctx_[a-f0-9]{20}$/.test(unifiedTok));
  const mig015 = readFileSync("supabase/migrations/015_third_round_hardening.sql", "utf8");
  assert.match(mig015, /\(pixel_config_id, context_token\)/);
});

test("Correção 3: Novo fbclid sobrescreve _fbc antigo e XCOD explícito é preservado integralmente", () => {
  const explicitXcod =
    "FBhQwK21wXxRCampaign|111hQwK21wXxRSet|222hQwK21wXxRAd|333hQwK21wXxRFeed";
  const doc = makeFakeDocument("_fbc=fb.1.1600000000000.OLD_CLICK_ID", [
    "https://pay.hotmart.com/G109117554G?off=zda4nuci&checkoutMode=10&sck=lp_claudio2_hero",
  ]);
  const windowObj: Record<string, unknown> = {
    location: {
      href: `https://cavandoopoco.vercel.app/?utm_source=FB&utm_campaign=Camp|111&utm_medium=Set|222&utm_content=Ad|333&utm_term=Feed&fbclid=NEW_CLICK_999&xcod=${encodeURIComponent(explicitXcod)}`,
      origin: "https://cavandoopoco.vercel.app",
      protocol: "https:",
      search: `?utm_source=FB&utm_campaign=Camp|111&utm_medium=Set|222&utm_content=Ad|333&utm_term=Feed&fbclid=NEW_CLICK_999&xcod=${encodeURIComponent(explicitXcod)}`,
    },
    crypto: { randomUUID: () => "12345678-1234-4234-8234-123456789012" },
  };
  const ctx = vm.createContext({
    window: windowObj,
    document: doc,
    localStorage: makeMemoryStorage(),
    sessionStorage: makeMemoryStorage(),
    URL,
    URLSearchParams,
    console: { warn: () => {} },
  });

  vm.runInContext(UTM_SCRIPT, ctx);

  // _fbc MUST now reference NEW_CLICK_999, NOT OLD_CLICK_ID
  assert.ok(doc.cookie.includes("NEW_CLICK_999"), `Esperado NEW_CLICK_999 em _fbc: ${doc.cookie}`);
  assert.equal(doc.cookie.includes("OLD_CLICK_ID"), false);

  // Explicit XCOD MUST be preserved verbatim on checkout link
  const outUrl = new URL(doc.anchors[0].href);
  assert.equal(outUrl.searchParams.get("xcod"), explicitXcod);
  assert.equal(outUrl.searchParams.get("off"), "zda4nuci");
  assert.equal(outUrl.searchParams.get("checkoutMode"), "10");

  // Downsell minimal wrap compatibility check (Correção 8)
  const downsellBase = new URL("https://pay.hotmart.com/G109117554G?off=4suwwxr5&checkoutMode=10");
  downsellBase.searchParams.set("sck", "lp_ae_exit_1990");
  const api = windowObj.RRBFY as { decorateUrl: (u: string) => string };
  const decoratedDownsell = new URL(api.decorateUrl(downsellBase.toString()));
  assert.equal(decoratedDownsell.searchParams.get("off"), "4suwwxr5");
  assert.equal(decoratedDownsell.searchParams.get("xcod"), explicitXcod);
  assert.equal(decoratedDownsell.searchParams.get("src"), "lp_ae_exit_1990");
});

test("Correção 5: resolvePixelDestinations bloqueia fallback cego e validatePixelPayload aceita pixel_credentials", () => {
  const unvalidated = resolvePixelDestinations({
    pixel_id: "1111111111,2222222222",
    access_token: "shared_tok",
    validated_pixel_ids: ["1111111111"],
  });
  assert.equal(unvalidated[0].credentialSource, "shared");
  assert.equal(unvalidated[1].credentialSource, "missing");
  assert.equal(unvalidated[1].accessToken, null);

  const perPixel = resolvePixelDestinations({
    pixel_id: "1111111111,2222222222",
    pixel_credentials: [
      { pixel_id: "1111111111", access_token: "tok_a" },
      { pixel_id: "2222222222", access_token: "tok_b" },
    ],
  });
  assert.equal(perPixel[0].accessToken, "tok_a");
  assert.equal(perPixel[1].accessToken, "tok_b");

  const valid = validatePixelPayload(
    {
      name: "Multi Pixel",
      pixel_id: "1111111111,2222222222",
      dashboard_id: "11111111-1111-4111-8111-111111111111",
      allowed_domains: "minhaloja.vercel.app",
      pixel_credentials: [{ pixel_id: "2222222222", access_token: "tok_b" }],
    },
    { isUpdate: false },
  );
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.pixelCredentials.length, 1);
    assert.equal(valid.value.pixelCredentials[0].pixel_id, "2222222222");
  }
});

test("Correção 7: segredo dedicado (sem service role), rate limit distribuído, domínio no navegador, consentimento e janela de 7 dias", async () => {
  const prevSecret = process.env.RRBFY_TRACKING_SECRET;
  const prevService = process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    delete process.env.RRBFY_TRACKING_SECRET;
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-long-service-role-key-not-for-hmac";
    assert.equal(getTrackingSigningSecret(), null);

    process.env.RRBFY_TRACKING_SECRET = "dedicated-tracking-hmac-secret-1234";
    assert.equal(getTrackingSigningSecret(), "dedicated-tracking-hmac-secret-1234");
  } finally {
    if (prevSecret === undefined) delete process.env.RRBFY_TRACKING_SECRET;
    else process.env.RRBFY_TRACKING_SECRET = prevSecret;
    if (prevService === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevService;
  }

  // Distributed rate limit uses RPC when available and falls back safely when null
  const fallback = new SlidingWindowRateLimiter();
  const distBlocked = await checkDistributedRateLimit(
    {
      key: "k1",
      limit: 2,
      windowSec: 60,
      rpc: async () => ({ allowed: false, retryAfterSec: 42 }),
    },
    fallback,
  );
  assert.equal(distBlocked.distributed, true);
  assert.equal(distBlocked.allowed, false);
  assert.equal(distBlocked.retryAfterSec, 42);

  // Browser domain check blocks unauthorized domain
  let fetchCalled = 0;
  const unauthScript = buildUniversalPixelScript({
    configId: "cfg-dom",
    pixelIds: ["1111111111"],
    mode: "both",
    endpoint: "https://preview.vercel.app/api/pixel.js?id=cfg-dom",
    installToken: "tok",
    capiEnabled: true,
    allowedDomains: ["autorizado.vercel.app"],
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: [],
    leadEnabled: false,
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: false,
    atcRuleType: "css_selector",
    atcRuleValue: "",
  });
  vm.runInContext(
    unauthScript,
    vm.createContext({
      window: {
        location: {
          href: "https://intruso.example.com/",
          hostname: "intruso.example.com",
          pathname: "/",
          search: "",
          origin: "https://intruso.example.com",
          protocol: "https:",
        },
        addEventListener: () => {},
      },
      document: makeFakeDocument(),
      sessionStorage: makeMemoryStorage(),
      localStorage: makeMemoryStorage(),
      history: { pushState: () => {}, replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: () => {
        fetchCalled += 1;
        return Promise.resolve({ json: () => Promise.resolve({}) });
      },
      console: { warn: () => {}, info: () => {} },
    }),
  );
  assert.equal(fetchCalled, 0, "Domínio não autorizado não pode executar nem enviar eventos");

  // Consent required blocks events until window.RRBFY.setConsent(true)
  let consentFetches = 0;
  const consentWin: Record<string, unknown> = {
    location: {
      href: "https://autorizado.vercel.app/",
      hostname: "autorizado.vercel.app",
      pathname: "/",
      search: "",
      origin: "https://autorizado.vercel.app",
      protocol: "https:",
    },
    addEventListener: () => {},
  };
  const consentScript = buildUniversalPixelScript({
    configId: "cfg-consent",
    pixelIds: ["1111111111"],
    mode: "server",
    endpoint: "https://preview.vercel.app/api/pixel.js?id=cfg-consent",
    installToken: "tok",
    capiEnabled: true,
    allowedDomains: ["autorizado.vercel.app"],
    requireConsent: true,
    icEnabled: true,
    icRuleType: "contains_text",
    icTexts: [],
    leadEnabled: false,
    leadRuleType: "form_submit",
    leadRuleValue: "",
    atcEnabled: false,
    atcRuleType: "css_selector",
    atcRuleValue: "",
  });
  vm.runInContext(
    consentScript,
    vm.createContext({
      window: consentWin,
      document: makeFakeDocument(),
      sessionStorage: makeMemoryStorage(),
      localStorage: makeMemoryStorage(),
      history: { pushState: () => {}, replaceState: () => {} },
      URL,
      URLSearchParams,
      fetch: () => {
        consentFetches += 1;
        return Promise.resolve({ json: () => Promise.resolve({}) });
      },
      console: { warn: () => {}, info: () => {} },
    }),
  );
  assert.equal(consentFetches, 0);
  (consentWin.RRBFY as { setConsent: (b: boolean) => void }).setConsent(true);
  assert.equal(consentFetches, 1);

  // Purchases > 7 days return null (no fabricated event_time)
  const nowSec = Math.floor(Date.parse("2026-12-26T12:00:00Z") / 1000);
  assert.equal(resolvePurchaseEventTime("2026-12-01T12:00:00Z", nowSec), null);
  assert.equal(
    buildPurchaseCapiPayload({
      order: {
        externalOrderId: "ORD-OLD",
        productName: "Produto",
        grossAmount: 27.9,
        netAmount: 20,
        occurredAt: "2026-12-01T12:00:00Z",
      },
      pixel: {
        purchase_value_mode: "sale_value",
        is_dedicated_test: false,
        test_event_code: null,
      },
      isTestOrder: false,
      nowSec,
    }),
    null,
  );
});

test("Correções 4, 5 e 6: verificação estática de migration 014, proteção de segredos e confiabilidade do monitor", () => {
  const mig014 = readFileSync("supabase/migrations/014_tracking_hardening.sql", "utf8");
  assert.match(mig014, /CREATE TABLE IF NOT EXISTS public\.pixel_test_sessions/);
  assert.match(mig014, /CREATE TABLE IF NOT EXISTS public\.pixel_secrets/);
  assert.match(mig014, /REVOKE SELECT \(access_token\)/);
  assert.match(mig014, /REVOKE SELECT \(pixel_credentials\)/);
  assert.match(mig014, /trg_prevent_pixel_event_log_accepted_downgrade/);
  assert.match(mig014, /trg_tracking_ctx_immutable_owner/);
  assert.match(mig014, /purge_expired_tracking_contexts/);
  assert.match(mig014, /rrbfy_rate_limit_hit/);

  const pixelRoute = readFileSync("src/app/api/pixel.js/route.ts", "utf8");
  assert.equal(pixelRoute.includes("Par navegador+servidor reportado"), false);
  assert.match(pixelRoute, /\.neq\("delivery_status", "accepted"\)/);
  assert.match(pixelRoute, /return "unavailable"/);
  assert.match(pixelRoute, /resolveServerTestSession/);

  const eventsRoute = readFileSync("src/app/api/integrations/pixel-events/route.ts", "utf8");
  assert.match(eventsRoute, /test_session_id/);
  assert.match(eventsRoute, /ev\.pixel_config_id\}::\$\{ev\.pixel_id\}::\$\{ev\.event_name\}::\$\{ev\.event_id\}/);

  const integrationsRoute = readFileSync("src/app/api/integrations/route.ts", "utf8");
  assert.match(integrationsRoute, /action === "set_dedicated_test"/);
  assert.match(integrationsRoute, /rrbfy_create_pixel_atomic/);
});
